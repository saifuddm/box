import { LIMITS } from "./types";

/**
 * Link previews fetch user-supplied URLs from the Worker, so every hop is checked:
 * https on the default port only, no credentials, no local hostnames, and every
 * A/AAAA answer for the hostname must be a public address. Redirects are followed
 * by hand so each target gets the same checks. One deadline covers DNS, redirects,
 * and reading the body, and at most LINK_PREVIEW_MAX_BYTES of the page are read.
 *
 * Deployed Workers also refuse private and loopback targets at Cloudflare's edge,
 * which covers DNS rebinding between our lookup and fetch()'s own lookup.
 * `wrangler dev` has no such guard, so these checks are the only ones locally.
 */

export interface LinkMeta {
  title: string | null;
  siteName: string | null;
  image: string | null;
}

export const EMPTY_LINK_META: LinkMeta = {
  title: null,
  siteName: null,
  image: null,
};

const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";
const USER_AGENT = "BoxLinkPreview/1.0 (+https://box.saifuddm.work)";
const BLOCKED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home.arpa",
  ".lan",
];

/** Returns the URL when a note is exactly one https URL, otherwise null. */
export function previewableUrl(text: string): URL | null {
  const trimmed = text.trim();
  if (!/^https:\/\/\S+$/i.test(trimmed)) {
    return null;
  }
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

function parseIpv4(text: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (!match) {
    return null;
  }
  const octets = match.slice(1).map(Number);
  return octets.every((o) => o <= 255) ? octets : null;
}

function isPublicIpv4([a, b, c]: number[]): boolean {
  if (a === 0 || a === 10 || a === 127) return false; // this network, private, loopback
  if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
  if (a === 169 && b === 254) return false; // link-local, cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false; // private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false; // IETF, TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return false; // 6to4 relay
  if (a === 192 && b === 168) return false; // private
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // TEST-NET-3
  if (a >= 224) return false; // multicast, reserved, broadcast
  return true;
}

/** Expands any IPv6 text form, including embedded IPv4, into eight 16-bit groups. */
function parseIpv6(text: string): number[] | null {
  let host: string;
  try {
    // The URL parser canonicalizes IPv6 (hex groups, no dotted IPv4 tail).
    host = new URL(`https://[${text}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const [head, tail] = host.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const fill = host.includes("::")
    ? 8 - headGroups.length - tailGroups.length
    : 0;
  const groups = [
    ...headGroups,
    ...Array<string>(fill).fill("0"),
    ...tailGroups,
  ].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff)
    ? groups
    : null;
}

function isPublicIpv6(g: number[]): boolean {
  // Only global unicast (2000::/3). This also rejects ::, ::1, IPv4-mapped and
  // IPv4-compatible forms, NAT64 (64:ff9b::/96), fc00::/7, fe80::/10, and ff00::/8.
  if ((g[0] & 0xe000) !== 0x2000) return false;
  if (g[0] === 0x2002) return false; // 6to4 can embed any IPv4 address
  if (g[0] === 0x2001 && g[1] < 0x0200) return false; // 2001::/23 special purpose, incl. Teredo
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // documentation
  return true;
}

/** True when `address` is an IPv4 or IPv6 address on the public internet. */
export function isPublicAddress(address: string): boolean {
  const v4 = parseIpv4(address);
  if (v4) {
    return isPublicIpv4(v4);
  }
  const v6 = parseIpv6(address);
  return v6 ? isPublicIpv6(v6) : false;
}

/**
 * Checks what the URL alone can tell: https, default port, no credentials,
 * no local hostnames, and no private IP literals. It does not resolve DNS.
 */
export function isAllowedUrl(url: URL): boolean {
  if (url.protocol !== "https:" || url.port !== "") {
    return false;
  }
  if (url.username || url.password) {
    return false;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[")) {
    return isPublicAddress(host.slice(1, -1));
  }
  if (parseIpv4(host)) {
    return isPublicAddress(host);
  }
  if (!host.includes(".") || host === "localhost") {
    return false;
  }
  return !BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

type FetchFn = typeof fetch;

/** Resolves A and AAAA over DNS-over-HTTPS; true only if every answer is public. */
async function resolvesToPublicAddresses(
  hostname: string,
  fetchFn: FetchFn,
  signal: AbortSignal,
): Promise<boolean> {
  const answers = await Promise.all(
    (["A", "AAAA"] as const).map(async (type) => {
      const res = await fetchFn(
        `${DOH_ENDPOINT}?name=${encodeURIComponent(hostname)}&type=${type}`,
        { headers: { Accept: "application/dns-json" }, signal },
      );
      if (!res.ok) {
        throw new Error(`DNS lookup failed (${res.status})`);
      }
      const data = (await res.json()) as {
        Status?: number;
        Answer?: { type?: number; data?: string }[];
      };
      // 0 is NOERROR and 3 is NXDOMAIN; anything else (such as SERVFAIL) fails closed.
      if (data.Status !== 0 && data.Status !== 3) {
        throw new Error(`DNS lookup failed (status ${data.Status})`);
      }
      return (data.Answer ?? [])
        .filter((a) => a.type === 1 || a.type === 28)
        .map((a) => String(a.data));
    }),
  );
  const addresses = answers.flat();
  return addresses.length > 0 && addresses.every(isPublicAddress);
}

async function isAllowedTarget(
  url: URL,
  fetchFn: FetchFn,
  signal: AbortSignal,
): Promise<boolean> {
  if (!isAllowedUrl(url)) {
    return false;
  }
  if (url.hostname.startsWith("[") || parseIpv4(url.hostname)) {
    return true; // IP literal, already checked by isAllowedUrl
  }
  return resolvesToPublicAddresses(url.hostname, fetchFn, signal);
}

async function readCapped(
  res: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<string> {
  if (!res.body) {
    return "";
  }
  const reader = res.body.getReader();
  const stop = () => reader.cancel().catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, maxBytes - total);
      chunks.push(chunk);
      total += chunk.byteLength;
    }
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith("#")) {
      const codePoint =
        entity[1].toLowerCase() === "x"
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10);
      return codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function cleanText(raw: string | undefined, maxLength: number): string | null {
  if (raw == null) {
    return null;
  }
  const text = decodeEntities(raw)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\s]+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim();
  return text || null;
}

function cleanImageUrl(raw: string | undefined, base: URL): string | null {
  if (!raw) {
    return null;
  }
  try {
    const url = new URL(decodeEntities(raw).trim(), base);
    // The viewer's browser loads this image, so apply the same address rules.
    return isAllowedUrl(url) && url.href.length <= 2048 ? url.href : null;
  } catch {
    return null;
  }
}

/** Reads og:title (or <title>), og:site_name, and og:image from a page's head. */
export function parseLinkMeta(html: string, pageUrl: URL): LinkMeta {
  const headEnd = html.search(/<\/head\s*>/i);
  const head = headEnd === -1 ? html : html.slice(0, headEnd);

  const meta = new Map<string, string>();
  for (const tag of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = new Map<string, string>();
    for (const attr of tag[0].matchAll(
      /([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g,
    )) {
      attrs.set(attr[1].toLowerCase(), attr[2] ?? attr[3] ?? attr[4] ?? "");
    }
    const key = (attrs.get("property") ?? attrs.get("name"))?.toLowerCase();
    const content = attrs.get("content");
    if (key && content != null && !meta.has(key)) {
      meta.set(key, content);
    }
  }

  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(head)?.[1];
  return {
    title: cleanText(meta.get("og:title") ?? titleTag, 300),
    siteName: cleanText(meta.get("og:site_name"), 100),
    image: cleanImageUrl(meta.get("og:image"), pageUrl),
  };
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
}

/**
 * Fetches a page's preview. Never throws: any blocked target, error, timeout,
 * or non-HTML response returns EMPTY_LINK_META.
 */
export async function fetchLinkMeta(
  start: URL,
  options: { fetch?: FetchFn; timeoutMs?: number } = {},
): Promise<LinkMeta> {
  const fetchFn = options.fetch ?? fetch;
  const signal = AbortSignal.timeout(
    options.timeoutMs ?? LIMITS.LINK_PREVIEW_TIMEOUT_MS,
  );

  const run = async (): Promise<LinkMeta> => {
    let url = start;
    for (let hop = 0; ; hop++) {
      if (!(await isAllowedTarget(url, fetchFn, signal))) {
        return EMPTY_LINK_META;
      }
      const res = await fetchFn(url.href, {
        method: "GET",
        redirect: "manual",
        signal,
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("Location");
        await res.body?.cancel();
        if (!location || hop >= LIMITS.LINK_PREVIEW_MAX_REDIRECTS) {
          return EMPTY_LINK_META;
        }
        url = new URL(location, url);
        continue;
      }

      const contentType = res.headers.get("Content-Type")?.toLowerCase() ?? "";
      if (
        !res.ok ||
        !/^(text\/html|application\/xhtml\+xml)\b/.test(contentType)
      ) {
        await res.body?.cancel();
        return EMPTY_LINK_META;
      }

      const html = await readCapped(
        res,
        LIMITS.LINK_PREVIEW_MAX_BYTES,
        signal,
      );
      return parseLinkMeta(html, url);
    }
  };

  try {
    return await Promise.race([run(), rejectOnAbort(signal)]);
  } catch {
    return EMPTY_LINK_META;
  }
}
