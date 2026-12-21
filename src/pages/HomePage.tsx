import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
} from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import {
  ArrowRight,
  Clock,
  Eye,
  Hourglass,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ScanLine,
  User,
} from "lucide-react";
import { HeaderLink, SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { BoxIcon } from "@/components/BoxIcon";
import { CodeInput } from "@/components/motion/CodeInput";
import { canScanQr } from "@/lib/qr-scan";
import { useSfx } from "@/components/motion/useSfx";
import type { Mood } from "@/components/motion/Mascot";
import { LazyMascot } from "@/components/motion/LazyMascot";
import { addTextItem, createBox } from "@/lib/api";
import {
  deriveAuthKey,
  generateSaltHex,
  MIN_PASSWORD_LENGTH,
} from "@/lib/crypto";
import {
  buildPasswordContent,
  generateBoxName,
  generatePassword,
} from "@/lib/quick-box-names";
import { useMedia } from "@/lib/use-media";
import { useOpenCode } from "@/lib/use-open-code";

const spring = { type: "spring", bounce: 0.25, duration: 0.45 } as const;
const fade = {
  initial: { opacity: 0, y: 16 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-40px" },
  transition: { duration: 0.4, ease: "easeOut" },
} as const;
const WORDS = ["note", "link", "photo", "file", "note"];

const STEPS = [
  ["Create a box", "One tap. No sign-up, no email, nothing to install."],
  [
    "Add anything",
    "Type, paste, or drop notes, links, photos, and files up to 50 MB.",
  ],
  [
    "Open it anywhere",
    "Scan the QR code or type the 6-character code on your other device.",
  ],
];
const USES = [
  [
    "Grocery list for the family",
    "Everyone adds what is missing, and the list is gone tomorrow.",
  ],
  [
    "iPhone to Windows",
    "Move a photo or link across without signing in to anything.",
  ],
  ["Plan a party", "Food options, activities, and the address in one place."],
  [
    "Print at a public computer",
    "Open the PDF on the library PC without logging in to email.",
  ],
];

/** The headline's noun rolls through each kind of item once, then stops. */
function RotatingWord() {
  const reduce = useReducedMotion();
  const [i, setI] = useState(reduce ? WORDS.length - 1 : 0);
  useEffect(() => {
    if (reduce) return;
    let k = 0;
    const t = setInterval(() => {
      k++;
      setI(k);
      if (k >= WORDS.length - 1) clearInterval(t);
    }, 1300);
    return () => clearInterval(t);
  }, [reduce]);
  return (
    <motion.span
      layout
      className="inline-grid overflow-hidden align-bottom text-mauve"
      transition={spring}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={i}
          initial={{ y: "100%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "-100%", opacity: 0 }}
          transition={spring}
        >
          {WORDS[i]}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
}

export default function HomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const reduce = useReducedMotion();
  const { sfx, buzz } = useSfx();
  const { openCode } = useOpenCode();
  const phone = useMedia("(max-width: 640px)");

  const [mood, setMood] = useState<Mood>("idle");
  // /create redirects here with the options open.
  const [options, setOptions] = useState(
    Boolean((location.state as { options?: boolean } | null)?.options),
  );
  const [name, setName] = useState(generateBoxName);
  const [pw, setPw] = useState("");
  const [generatedPw, setGeneratedPw] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState<"quick" | "form" | null>(null);
  const [err, setErr] = useState("");

  // Once a box is about to open, late responses and other actions are ignored.
  const alive = useRef(true);
  const leaving = useRef(false);
  const resolving = useRef(false);
  const timer = useRef(0);
  useEffect(
    () => () => {
      alive.current = false;
      window.clearTimeout(timer.current);
    },
    [],
  );

  // The box exists but its generated password couldn't be saved as a note.
  const [unsavedNote, setUnsavedNote] = useState<{
    id: string;
    name: string;
    password: string;
  } | null>(null);
  const locked = busy !== null || unsavedNote !== null;

  const open = (id: string, boxName: string, password: boolean) => {
    leaving.current = true;
    sfx("pop");
    setMood("added");
    timer.current = window.setTimeout(
      () => {
        navigate(`/${id}`);
        toast(
          password
            ? `Created ${boxName}, locked with a password`
            : `Created ${boxName}`,
        );
      },
      reduce ? 0 : 700,
    );
  };

  const saveNote = async (note: {
    id: string;
    name: string;
    password: string;
  }) => {
    try {
      await addTextItem(note.id, buildPasswordContent(note.password));
    } catch {
      if (!alive.current) return;
      setBusy(null);
      setUnsavedNote(note);
      return;
    }
    if (!alive.current) return;
    setUnsavedNote(null);
    open(note.id, note.name, true);
  };

  const create = async (
    boxName: string,
    password: string,
    mode: "quick" | "form",
  ) => {
    if (locked || leaving.current || resolving.current) return;
    setErr("");
    const trimmed = boxName.trim();
    if (!trimmed)
      return setErr("Give the box a name, or use New box for a random one.");
    if (password && password.length < MIN_PASSWORD_LENGTH)
      return setErr(
        `Passwords need at least ${MIN_PASSWORD_LENGTH} characters.`,
      );
    setBusy(mode);
    let created: { id: string; name: string };
    try {
      let passSalt: string | null = null;
      let authKey: string | null = null;
      if (password) {
        // The password is stretched here, so only a derived key leaves the device.
        passSalt = generateSaltHex();
        authKey = await deriveAuthKey(password, passSalt);
      }
      created = await createBox({ name: trimmed, passSalt, authKey });
    } catch (e) {
      if (!alive.current) return;
      setErr(
        e instanceof Error ? e.message : "Couldn't create the box. Try again.",
      );
      setBusy(null);
      return;
    }
    if (!alive.current) return;
    // A generated password is saved as the first note, so the creator can't lose it.
    if (password && password === generatedPw) {
      await saveNote({ id: created.id, name: created.name, password });
    } else {
      open(created.id, created.name, Boolean(password));
    }
  };

  const enterCode = async (code: string) => {
    if (locked || leaving.current) return "Wait for your new box to open.";
    resolving.current = true;
    const result = await openCode(code);
    resolving.current = false;
    if (result === "ok") leaving.current = true;
    return result;
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void create(name, pw, "form");
  };

  const poke = () => {
    sfx("pop");
    buzz(10);
  };
  const mascot = (size: number) => (
    <LazyMascot
      mood={mood}
      size={size}
      preload={["added"]}
      onDone={() => setMood("idle")}
      onPoke={poke}
    />
  );

  return (
    <div className="mx-auto max-w-[1120px] overflow-x-clip px-4 pb-12 sm:px-7 sm:pb-16">
      <SiteHeader>
        <HeaderLink to="/about">About</HeaderLink>
        <HeaderLink to="/why">Why</HeaderLink>
        <HeaderLink to="/demo">Demo</HeaderLink>
      </SiteHeader>

      <section className="grid grid-cols-1 items-center gap-8 pt-6 pb-12 min-[901px]:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] min-[901px]:gap-14 min-[901px]:pt-12 min-[901px]:pb-[72px]">
        <div className="grid min-w-0 content-start gap-[22px]">
          <h1 className="m-0 text-[34px] leading-[38px] font-[650] tracking-[-0.03em] text-balance min-[641px]:text-[44px] min-[641px]:leading-[48px] min-[901px]:text-[56px] min-[901px]:leading-[60px]">
            <LayoutGroup>
              <motion.span layout>Move a </motion.span>
              <RotatingWord />
              <br />
              between your devices.
            </LayoutGroup>
          </h1>
          <p className="m-0 max-w-[34em] text-base leading-6 text-pretty text-sub min-[641px]:text-[19px] min-[641px]:leading-7">
            Drop a note, link, photo, or file into a box. Open it on your phone
            or any computer. It deletes itself after 24 hours.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <motion.button
              type="button"
              className="btn pri lg max-[640px]:w-full"
              whileTap={{ scale: 0.96 }}
              disabled={locked}
              onClick={() => void create(generateBoxName(), "", "quick")}
            >
              {busy === "quick" ? (
                <Loader2 className="size-[18px] motion-safe:animate-spin" />
              ) : (
                <Plus className="size-[18px]" />
              )}
              New box
            </motion.button>
            <button
              type="button"
              className="btn ghost"
              aria-expanded={options}
              aria-controls="box-options"
              onClick={() => {
                setOptions((o) => !o);
                setErr("");
              }}
            >
              <motion.span
                animate={{ rotate: options ? 90 : 0 }}
                className="inline-grid"
              >
                <ArrowRight className="size-3.5" />
              </motion.span>
              Name it, add a password
            </button>
          </div>

          <AnimatePresence initial={false}>
            {options && (
              <motion.div
                id="box-options"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={spring}
                className="min-w-0 overflow-hidden"
              >
                <form
                  className="panel mt-0.5 grid-cols-1 gap-3.5 p-[18px]"
                  onSubmit={submit}
                >
                  <label className="field">
                    <span>Box name</span>
                    <span className="flex items-center gap-2">
                      <input
                        className="input font-mono text-sm"
                        value={name}
                        maxLength={80}
                        disabled={locked}
                        onChange={(e) => {
                          setName(e.target.value);
                          setErr("");
                        }}
                      />
                      <button
                        type="button"
                        className="btn ic"
                        aria-label="Another random name"
                        disabled={locked}
                        onClick={() => {
                          setName(generateBoxName());
                          setErr("");
                          sfx("tick");
                        }}
                      >
                        <RefreshCw className="size-4" />
                      </button>
                    </span>
                  </label>
                  <label className="field">
                    <span>
                      Password{" "}
                      <span className="muted ml-1 font-normal">
                        optional, at least {MIN_PASSWORD_LENGTH} characters
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <input
                        className="input"
                        type={showPw ? "text" : "password"}
                        value={pw}
                        disabled={locked}
                        autoComplete="new-password"
                        placeholder="Leave empty for link-only access"
                        onChange={(e) => {
                          setPw(e.target.value);
                          setErr("");
                        }}
                      />
                      <button
                        type="button"
                        className="btn ic"
                        aria-label={showPw ? "Hide password" : "Show password"}
                        aria-pressed={showPw}
                        onClick={() => setShowPw((s) => !s)}
                      >
                        <Eye className="size-4" />
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={locked}
                        onClick={() => {
                          const p = generatePassword();
                          setErr("");
                          setPw(p);
                          setGeneratedPw(p);
                          setShowPw(true);
                          sfx("tick");
                        }}
                      >
                        Generate
                      </button>
                    </span>
                  </label>
                  {pw && pw === generatedPw && (
                    <div className="muted">
                      The generated password is saved as the box's first note.
                    </div>
                  )}
                  <AnimatePresence>
                    {err && (
                      <motion.div
                        role="alert"
                        className="err"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                      >
                        {err}
                      </motion.div>
                    )}
                  </AnimatePresence>
                  <div className="flex flex-wrap items-center gap-2">
                    <button className="btn pri" type="submit" disabled={locked}>
                      {busy === "form" ? (
                        <Loader2 className="size-4 motion-safe:animate-spin" />
                      ) : pw ? (
                        <Lock className="size-4" />
                      ) : (
                        <Plus className="size-4" />
                      )}
                      Create {pw ? "locked box" : "box"}
                    </button>
                    <span className="muted">
                      The password is stretched in your browser before it leaves
                      your device.
                    </span>
                  </div>
                </form>
              </motion.div>
            )}
          </AnimatePresence>

          {err && !options && (
            <div role="alert" className="err">
              {err}
            </div>
          )}

          {unsavedNote && (
            <div
              role="alert"
              className="panel gap-2 p-4"
              ref={(el) => el?.scrollIntoView({ block: "nearest" })}
            >
              <b className="text-[15px]">
                {unsavedNote.name} is ready, but its password note didn't save.
              </b>
              <span className="muted">
                Copy the password now. You'll need it to open the box.
              </span>
              <code className="font-mono text-sm select-all">
                {unsavedNote.password}
              </code>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn pri"
                  disabled={busy !== null}
                  onClick={() => {
                    setBusy("form");
                    void saveNote(unsavedNote);
                  }}
                >
                  {busy === "form" && (
                    <Loader2 className="size-4 motion-safe:animate-spin" />
                  )}
                  Save the note again
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null}
                  onClick={() => {
                    const note = unsavedNote;
                    setUnsavedNote(null);
                    open(note.id, note.name, true);
                  }}
                >
                  Open the box without it
                </button>
              </div>
            </div>
          )}

          <div className="relative grid gap-2">
            {/* On phones it peeks in from the screen's edge, like it came from another device. */}
            {phone && (
              <div className="absolute -right-10 -bottom-3 -rotate-12">
                {mascot(112)}
              </div>
            )}
            <div className="muted">Opening a box from another device?</div>
            <div className="flex flex-wrap items-start gap-3">
              <CodeInput onDone={enterCode} />
              {canScanQr() && (
                <Link to="/open?scan" className="btn">
                  <ScanLine className="size-4" /> Scan QR
                </Link>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-sub">
            <span className="inline-flex items-center gap-1.5">
              <User className="size-3.5" /> No account
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Eye className="size-3.5" /> Unlisted link
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="size-3.5" /> Optional password
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Hourglass className="size-3.5" /> Deleted after 24 hours
            </span>
          </div>
        </div>

        {!phone && (
          <div className="relative min-w-0 min-[901px]:pt-[70px]">
            <div className="absolute -top-[30px] right-[8%] z-[2] max-[900px]:-top-[60px]">
              {mascot(150)}
            </div>
            <Preview />
          </div>
        )}
      </section>

      <motion.section className="grid gap-[18px] pt-2 pb-14" {...fade}>
        <h2 className="m-0 text-2xl leading-[30px] font-semibold">
          How it works
        </h2>
        <div className="grid grid-cols-1 gap-4 min-[901px]:grid-cols-3 min-[901px]:gap-7">
          {STEPS.map(([title, text], i) => (
            <motion.div
              key={title}
              className="flex items-start gap-3.5"
              {...fade}
              transition={{ ...fade.transition, delay: i * 0.08 }}
            >
              <span className="grid size-[30px] flex-none place-items-center rounded-full bg-mauve/14 text-sm font-semibold text-mauve">
                {i + 1}
              </span>
              <div>
                <h3 className="m-0 mb-0.5 text-base font-semibold">{title}</h3>
                <div className="muted">{text}</div>
              </div>
            </motion.div>
          ))}
        </div>
      </motion.section>

      <motion.section className="grid gap-[18px] pt-2 pb-14" {...fade}>
        <h2 className="m-0 text-2xl leading-[30px] font-semibold">
          What people use it for
        </h2>
        <div className="grid grid-cols-1 gap-3.5 min-[641px]:grid-cols-2 min-[901px]:grid-cols-4">
          {USES.map(([title, text], i) => (
            <motion.div
              key={title}
              className="panel content-start gap-1 p-[18px]"
              {...fade}
              transition={{ ...fade.transition, delay: i * 0.06 }}
              whileHover={{ y: -3 }}
            >
              <h3 className="m-0 mb-0.5 text-base font-semibold">{title}</h3>
              <div className="muted">{text}</div>
            </motion.div>
          ))}
        </div>
      </motion.section>

      <SiteFooter />
    </div>
  );
}

/** A picture of a box page that opens the demo. */
function Preview() {
  return (
    <motion.div whileHover={{ y: -4 }} transition={spring}>
      <Link
        to="/demo"
        aria-label="Try the demo box"
        className="block overflow-hidden rounded-[18px] bg-surface text-text no-underline shadow-[0_0_0_1px_var(--line),0_30px_60px_-30px_rgb(76_79_105/.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mauve"
      >
        <div className="flex items-center gap-1.5 border-b border-line px-3.5 py-2.5">
          <span className="size-2.5 rounded-full bg-line" />
          <span className="size-2.5 rounded-full bg-line" />
          <span className="size-2.5 rounded-full bg-line" />
          <span className="ml-2.5 inline-flex items-center gap-1.5 rounded-md bg-background px-2.5 py-0.5 text-xs text-sub">
            <BoxIcon size={12} className="text-mauve" />{" "}
            box.saifuddm.work/grocery-run
          </span>
        </div>
        <div className="grid gap-3.5 bg-background p-[18px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-lg font-semibold">grocery-run</span>
            <span className="chip">
              <Clock className="size-3" /> 23h left
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5 rounded-xl bg-surface p-3.5 shadow-[0_0_0_1px_var(--line)]">
              <b>Grocery run</b>
              <span className="muted">☐ Lemons ☐ Basil ☑ Milk ☑ Eggs</span>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="grid size-7 flex-none place-items-center rounded-[7px] bg-[#40a02b] text-[13px] font-bold text-white">
                  M
                </span>
                <span className="muted min-w-0">
                  Farmers Market at Evergreen Brick Works
                </span>
              </div>
            </div>
            <div className="flex flex-col items-start gap-1.5 rounded-xl bg-surface p-3.5 shadow-[0_0_0_1px_var(--line)]">
              <b>Open on another device</b>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-white p-1 leading-[0]">
                  <QRCodeSVG
                    value={`${window.location.origin}/demo`}
                    size={64}
                    fgColor="#4c4f69"
                  />
                </span>
                <span className="font-mono text-lg font-semibold tracking-[1px]">
                  7UC-QH3
                </span>
              </div>
            </div>
          </div>
          <span className="muted">Try the demo →</span>
        </div>
      </Link>
    </motion.div>
  );
}
