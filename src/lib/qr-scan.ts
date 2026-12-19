// Chrome, Edge, and Android ship BarcodeDetector; TypeScript's DOM types don't include it yet.
export interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (options: {
      formats: string[];
    }) => BarcodeDetectorLike;
  }
}

/** Safari and Firefox have no BarcodeDetector, so they get no scan button instead of a scanning library. */
export const canScanQr = () =>
  typeof window !== "undefined" &&
  "BarcodeDetector" in window &&
  Boolean(navigator.mediaDevices?.getUserMedia);

/** What a scanned QR code points at: a box on this site, a pairing code, or nothing Box can open. */
export function readScan(
  text: string,
  origin: string,
): { path: string } | { code: string } | null {
  const value = text.trim();
  const code = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^[A-Z0-9]{3}-?[A-Z0-9]{3}$/i.test(value)) return { code };
  try {
    const url = new URL(value);
    // Only a box page opens: a 22-character box ID (128 random bits in base64url), or the demo.
    if (
      url.origin === origin &&
      /^\/([A-Za-z0-9_-]{22}|demo)$/.test(url.pathname)
    )
      return { path: url.pathname };
  } catch {
    // Not a URL.
  }
  return null;
}
