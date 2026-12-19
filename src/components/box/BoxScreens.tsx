import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronLeft, Loader2, Lock, Plus, Smartphone } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { BoxIcon } from "@/components/BoxIcon";
import { LazyMascot } from "@/components/motion/LazyMascot";
import { useSfx } from "@/components/motion/useSfx";
import { ApiError, createBox, unlockBox } from "@/lib/api";
import { deriveAuthKey } from "@/lib/crypto";
import { generateBoxName } from "@/lib/quick-box-names";

/** The narrow centered column the box's status screens share. */
function Screen({
  children,
  back = true,
}: {
  children: ReactNode;
  back?: boolean;
}) {
  return (
    <div className="mx-auto max-w-[1120px] px-4 pb-12 sm:px-7">
      <SiteHeader />
      <div className="mx-auto mt-12 grid max-w-[520px] gap-4">
        {back && (
          <Link
            to="/"
            className="inline-flex w-fit items-center gap-1 text-sm text-sub no-underline hover:text-text"
          >
            <ChevronLeft className="size-4" /> Home
          </Link>
        )}
        {children}
      </div>
    </div>
  );
}

const title =
  "m-0 text-4xl leading-[42px] font-[650] tracking-[-0.02em] text-balance";
const lead = "m-0 max-w-[62ch] text-pretty text-sub";

/** Makes a box with a random name and opens it, for screens that offer a fresh start. */
function NewBoxButton() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Someone who leaves while the box is being made shouldn't be pulled back into it.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return (
    <>
      <button
        type="button"
        className="btn pri"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const created = await createBox({ name: generateBoxName() });
            if (alive.current) navigate(`/${created.id}`);
          } catch (e) {
            if (!alive.current) return;
            setError(
              e instanceof Error
                ? e.message
                : "Couldn't create a box. Try again.",
            );
            setBusy(false);
          }
        }}
      >
        {busy ? (
          <Loader2 className="size-4 motion-safe:animate-spin" />
        ) : (
          <Plus className="size-4" />
        )}{" "}
        New box
      </button>
      {error && (
        <div role="alert" className="err basis-full">
          {error}
        </div>
      )}
    </>
  );
}

export function LoadingScreen() {
  return (
    <Screen back={false}>
      <div className="grid justify-items-center py-16 text-sub" role="status">
        <Loader2 className="size-8 motion-safe:animate-spin" />
        <span className="sr-only">Opening the box…</span>
      </div>
    </Screen>
  );
}

/** Boxes delete themselves after 24 hours. The Worker no longer knows the name, so the screen doesn't either. */
export function ExpiredScreen() {
  return (
    <Screen back={false}>
      <LazyMascot mood="wilt" size={160} follow={false} />
      <h1 className={title}>This box has expired</h1>
      <p className={lead}>
        Boxes delete themselves 24 hours after they're created, and everything
        in this one is gone. Make a new one and send it again.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <NewBoxButton />
        <Link to="/" className="btn">
          Home
        </Link>
      </div>
    </Screen>
  );
}

export function NotFoundScreen() {
  return (
    <Screen back={false}>
      <span className="tile size-16 rounded-2xl">
        <BoxIcon size={44} />
      </span>
      <h1 className={title}>There's no box at this link</h1>
      <p className={lead}>
        It may have been deleted, or the link has a typo. Boxes can't be listed
        or searched, so only the exact link or a pairing code opens one.
      </p>
      <div className="flex flex-wrap gap-2">
        <Link to="/open" className="btn pri">
          <Smartphone className="size-4" /> Open with a code
        </Link>
        <Link to="/" className="btn">
          Home
        </Link>
      </div>
    </Screen>
  );
}

export function ErrorScreen({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <Screen>
      <h1 className={title}>This box didn't load</h1>
      <p className={lead}>{message}</p>
      <button
        type="button"
        className="btn pri justify-self-start"
        onClick={onRetry}
      >
        Try again
      </button>
    </Screen>
  );
}

const SHAKE = { x: [0, -10, 10, -7, 5, 0], transition: { duration: 0.4 } };

/** A password box asks for its password on its own screen. A wrong one shakes the form; the right one turns the lid into a check. */
export function LockedScreen({
  boxId,
  name,
  passSalt,
  onReload,
}: {
  boxId: string;
  name: string;
  passSalt: string;
  /** Loads the box again: after unlocking, or when it turns out to be gone. */
  onReload: () => void;
}) {
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only a wrong password marks the field invalid and shakes; a lockout or a network error doesn't.
  const [invalid, setInvalid] = useState(false);
  // Each wrong password flips between two identical shake variants, so motion replays it without useAnimate.
  const [shakes, setShakes] = useState(0);
  const reduce = useReducedMotion();
  const { sfx, buzz } = useSfx();

  const submit = async () => {
    if (!password || busy || ok) return;
    setBusy(true);
    setError(null);
    setInvalid(false);
    try {
      // The password is stretched here, so only a derived key leaves the device.
      const authKey = await deriveAuthKey(password, passSalt);
      await unlockBox({ boxId, authKey, remember });
      setOk(true);
      sfx("chime");
      buzz(15);
      window.setTimeout(onReload, reduce ? 0 : 1600);
    } catch (e) {
      // The box expired or was deleted while this screen was open, so show that screen instead.
      if (e instanceof ApiError && (e.status === 404 || e.status === 410))
        return onReload();
      const wrong = e instanceof ApiError && e.status === 401;
      setError(
        wrong
          ? "That password doesn't match. Check for typos and try again."
          : e instanceof Error
            ? e.message
            : "Couldn't check the password. Try again.",
      );
      buzz(40);
      if (wrong) {
        setInvalid(true);
        if (!reduce) setShakes((n) => n + 1);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <motion.form
        className="panel gap-3.5 p-[22px]"
        variants={{ rest: { x: 0 }, a: SHAKE, b: SHAKE }}
        initial={false}
        animate={shakes === 0 ? "rest" : shakes % 2 ? "a" : "b"}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="flex items-center gap-3.5">
          <div className="size-16 flex-none">
            {ok ? (
              <LazyMascot mood="added" size={64} follow={false} />
            ) : (
              <span className="tile size-16 rounded-2xl text-text">
                <Lock className="size-7" />
              </span>
            )}
          </div>
          <div className="min-w-0">
            <h1 className="m-0 text-[26px] leading-8 font-[650] tracking-[-0.02em] text-balance [overflow-wrap:anywhere]">
              {ok ? `Unlocking ${name}` : `${name} is locked`}
            </h1>
            <div className="muted" aria-live="polite">
              {ok
                ? "Password accepted."
                : "Enter the password whoever made this box shared with you."}
            </div>
          </div>
        </div>
        <label className="field">
          <span>Password</span>
          <input
            className="input"
            type="password"
            autoFocus
            autoComplete="current-password"
            placeholder="Password"
            value={password}
            // Read-only rather than disabled while checking, so focus stays in the field for the next try.
            readOnly={busy}
            disabled={ok}
            aria-invalid={invalid}
            aria-describedby={error ? "unlock-error" : undefined}
            onChange={(e) => {
              setPassword(e.target.value);
              setError(null);
              setInvalid(false);
            }}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={remember}
            disabled={busy || ok}
            onChange={(e) => setRemember(e.target.checked)}
          />
          Remember on this device for 24 hours
        </label>
        <AnimatePresence>
          {error && (
            <motion.div
              id="unlock-error"
              role="alert"
              className="err"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="btn pri"
            type="submit"
            disabled={!password || busy || ok}
          >
            {busy ? (
              <Loader2 className="size-4 motion-safe:animate-spin" />
            ) : (
              <Lock className="size-4" />
            )}
            {busy ? "Checking…" : "Unlock"}
          </button>
          <Link to="/" className="btn">
            Cancel
          </Link>
        </div>
      </motion.form>
    </Screen>
  );
}
