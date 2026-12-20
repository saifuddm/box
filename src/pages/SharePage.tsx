import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ChevronLeft, File as FileIcon, Link2, StickyNote } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { useSfx } from "@/components/motion/useSfx";
import {
  addTextItem,
  createBox,
  formatBytes,
  inferUploadKind,
  uploadFileToBox,
} from "@/lib/api";
import { generateBoxName } from "@/lib/quick-box-names";
import { recentBoxes, type RecentBox } from "@/lib/recent-boxes";
import {
  clearShareInbox,
  readShareInbox,
  type SharedPayload,
} from "@/lib/share-inbox";

/** A box opened on this device this recently is offered as the place for a share, next to New box. */
const RECENT_MS = 15 * 60e3;
const MAX_ITEMS = 25;
const MAX_BYTES = 50 * 1024 * 1024;

/** The iOS Shortcut, built and signed by scripts/build-shortcut.py. */
const SHORTCUT_URL = "/Send%20to%20Boxjelly.shortcut";

type Phase =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "ready"; share: SharedPayload }
  | { kind: "sending"; share: SharedPayload; done: number }
  | { kind: "failed"; share: SharedPayload; message: string; boxId?: string };

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[1120px] px-4 pb-12 sm:px-7">
      <SiteHeader />
      <div className="mx-auto mt-10 grid max-w-[520px] gap-4">
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-1 text-sm text-sub no-underline hover:text-text"
        >
          <ChevronLeft className="size-4" /> Home
        </Link>
        <h1 className="m-0 text-4xl leading-[42px] font-[650] tracking-[-0.02em] text-balance">
          {title}
        </h1>
        {children}
      </div>
    </div>
  );
}

/** How to get Boxjelly into the share sheet, shown when /share opens with nothing shared. */
function SetupGuide() {
  return (
    <>
      <p className="m-0 text-pretty text-sub">
        Share a photo, file, or link from any app, then open it on another
        device with a QR code or a 6-character code.
      </p>
      <section className="panel gap-3 p-4 sm:p-5">
        <h2 className="m-0 text-[15px] font-semibold">iPhone and iPad</h2>
        <p className="m-0 text-pretty text-sub">
          Add the Send to Boxjelly shortcut. Then tap Share in any app and
          choose Send to Boxjelly near the bottom of the list.
        </p>
        <a className="btn pri justify-self-start" href={SHORTCUT_URL}>
          Add the shortcut
        </a>
      </section>
      <section className="panel gap-3 p-4 sm:p-5">
        <h2 className="m-0 text-[15px] font-semibold">Android</h2>
        <p className="m-0 text-pretty text-sub">
          Open Boxjelly in Chrome and choose Install app from the menu. Boxjelly
          then shows up in the share sheet next to your other apps.
        </p>
      </section>
    </>
  );
}

function ShareList({ share }: { share: SharedPayload }) {
  // Made once per share; the page is short-lived, so they're left for the browser to free.
  const [thumbs] = useState(() =>
    share.files.map((f) =>
      inferUploadKind(f) === "image" ? URL.createObjectURL(f) : "",
    ),
  );

  return (
    <ul className="panel m-0 list-none gap-3 p-3">
      {share.note && (
        <li className="flex items-center gap-3">
          <span className="grid size-12 flex-none place-items-center rounded-[10px] bg-chip text-sub">
            {/^https?:\/\/\S+$/i.test(share.note) ? (
              <Link2 className="size-5" />
            ) : (
              <StickyNote className="size-5" />
            )}
          </span>
          <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">
            {share.note}
          </span>
        </li>
      )}
      {share.files.map((file, i) => (
        <li key={i} className="flex items-center gap-3">
          {thumbs[i] ? (
            <img
              src={thumbs[i]}
              alt=""
              className="size-12 flex-none rounded-[10px] bg-chip object-cover"
            />
          ) : (
            <span className="grid size-12 flex-none place-items-center rounded-[10px] bg-chip text-sub">
              <FileIcon className="size-5" />
            </span>
          )}
          <span className="grid min-w-0">
            <span className="truncate font-medium">{file.name}</span>
            <span className="muted">{formatBytes(file.size)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Where the share sheet sends things. On Android the service worker hands over what was shared and this page asks
 * which box it goes in; the iOS Shortcut only lands here to explain an error. Opened directly, it shows how to set
 * sharing up.
 */
export default function SharePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const shortcutError = params.get("error");
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const { sfx } = useSfx();
  const [recent] = useState<RecentBox | undefined>(() =>
    recentBoxes().find(
      (b) => b.openedAt !== undefined && Date.now() - b.openedAt < RECENT_MS,
    ),
  );

  useEffect(() => {
    let live = true;
    readShareInbox()
      .catch(() => null)
      .then((share) => {
        if (!live) return;
        setPhase(
          share && (share.note || share.files.length)
            ? { kind: "ready", share }
            : { kind: "empty" },
        );
      });
    return () => {
      live = false;
    };
  }, []);

  if (shortcutError) {
    return (
      <Shell title="That didn't send">
        <div role="alert" className="err">
          {shortcutError}
        </div>
        <Link to="/" className="btn justify-self-start">
          Go to Boxjelly
        </Link>
      </Shell>
    );
  }
  if (phase.kind === "loading") return null;
  if (phase.kind === "empty") {
    return (
      <Shell title="Send to Boxjelly from any app">
        <SetupGuide />
      </Shell>
    );
  }

  const { share } = phase;
  const total = share.files.length + (share.note ? 1 : 0);
  const bytes = share.files.reduce((s, f) => s + f.size, 0);
  const tooBig =
    total > MAX_ITEMS
      ? `A box holds up to ${MAX_ITEMS} items, and this share has ${total}.`
      : bytes > MAX_BYTES
        ? `This share is ${formatBytes(bytes)}, over the 50 MB a box holds.`
        : null;

  // Items go in one at a time, the note first, so a failure says how far it got.
  const send = async (target: RecentBox | undefined) => {
    sfx("pop");
    let boxId = target?.id;
    let done = 0;
    setPhase({ kind: "sending", share, done });
    try {
      boxId ??= (await createBox({ name: generateBoxName() })).id;
      if (share.note) {
        await addTextItem(boxId, share.note);
        setPhase({ kind: "sending", share, done: ++done });
      }
      for (const file of share.files) {
        await uploadFileToBox(boxId, file);
        setPhase({ kind: "sending", share, done: ++done });
      }
      await clearShareInbox().catch(() => {});
      navigate(`/${boxId}?handoff=1`, { replace: true });
    } catch (err) {
      setPhase({
        kind: "failed",
        share,
        message: err instanceof Error ? err.message : "Couldn't send that.",
        // Once something is in the box, trying again would add it twice, so the page offers the box instead.
        boxId: done > 0 || target ? boxId : undefined,
      });
    }
  };

  return (
    <Shell title="Send to Boxjelly">
      <ShareList share={share} />
      {tooBig ? (
        <div role="alert" className="err">
          {tooBig}
        </div>
      ) : phase.kind === "failed" ? (
        <>
          <div role="alert" className="err">
            {phase.message}
          </div>
          {phase.boxId ? (
            <Link
              to={`/${phase.boxId}`}
              replace
              className="btn pri justify-self-start"
            >
              Open the box
            </Link>
          ) : (
            <button
              type="button"
              className="btn pri justify-self-start"
              onClick={() => setPhase({ kind: "ready", share })}
            >
              Try again
            </button>
          )}
        </>
      ) : phase.kind === "sending" ? (
        <p className="muted m-0" aria-live="polite">
          Sending {Math.min(phase.done + 1, total)} of {total}…
        </p>
      ) : (
        <div className="grid gap-2">
          <div className="muted">Put it in</div>
          <button
            type="button"
            className="btn pri lg justify-start"
            onClick={() => void send(undefined)}
          >
            New box
          </button>
          {recent && (
            <button
              type="button"
              className="btn lg justify-start"
              onClick={() => void send(recent)}
            >
              <span className="truncate font-mono">{recent.name}</span>
            </button>
          )}
          <p className="muted m-0">
            New boxes delete themselves after 24 hours.
          </p>
        </div>
      )}
    </Shell>
  );
}
