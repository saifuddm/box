import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import {
  Box,
  Home,
  Moon,
  PlayCircle,
  Plus,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useTheme } from "@/components/useTheme";
import { useSfx } from "@/components/motion/useSfx";
import { cn } from "@/lib/utils";
import { useMedia } from "@/lib/use-media";
import { recentBoxes } from "@/lib/recent-boxes";
import type { PageCommands } from "./useCommands";

const HOUR = 3600e3;
const timeLeft = (expiresAt: number) => {
  const ms = expiresAt - Date.now();
  return ms >= HOUR
    ? `${Math.floor(ms / HOUR)}h left`
    : `${Math.max(1, Math.ceil(ms / 60e3))}m left`;
};

/** How much of the bottom of the window the on-screen keyboard covers, so a sheet can sit above it. */
function useKeyboardInset(active: boolean) {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;
    const update = () =>
      setInset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      setInset(0);
    };
  }, [active]);
  return inset;
}

/** The ⌘K menu: this page's commands, recent boxes, places to go, and preferences. A bottom sheet on phones. */
export default function Palette({
  open,
  onOpenChange,
  page,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  page: RefObject<PageCommands | null>;
}) {
  const navigate = useNavigate();
  const { soundOn, toggleSound } = useSfx();
  const { resolvedTheme, setTheme } = useTheme();
  const { pathname } = useLocation();
  const phone = useMedia("(max-width: 640px)");
  const keyboard = useKeyboardInset(open && phone);
  // Close first, then act, so a command that opens a dialog or moves focus isn't undone by the menu closing.
  const run = (fn: () => void) => () => {
    onOpenChange(false);
    window.setTimeout(fn, 60);
  };
  // A page command runs only if the page that listed it is still the one showing, using its latest action.
  const runPage = (owner: string, id: string, duringTap?: boolean) => {
    const act = () => {
      const live = page.current;
      if (live?.owner === owner) live.commands.find((c) => c.id === id)?.run();
    };
    if (!duringTap) return run(act);
    return () => {
      act();
      onOpenChange(false);
    };
  };
  // Read while open; the page updates it as it renders.
  const current = open ? page.current : null;
  const recent = open
    ? recentBoxes()
        .filter((b) => pathname !== `/${b.id}`)
        .slice(0, 5)
    : [];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="cmdk-overlay" />
        <Dialog.Content
          cmdk-dialog=""
          aria-label="Command menu"
          aria-describedby={undefined}
          style={{ "--keyboard": `${keyboard}px` } as CSSProperties}
          // On a phone, opening the keyboard right away would cover the list. Tapping the search field opens it.
          onOpenAutoFocus={(e) => {
            if (!phone) return;
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
        >
          <Dialog.Title className="sr-only">Command menu</Dialog.Title>
          <Command label="Command menu">
            <Command.Input placeholder="Type a command…" />
            <Command.List>
              <Command.Empty>No matching command.</Command.Empty>
              {current && current.commands.length > 0 && (
                <Command.Group heading={current.heading}>
                  {current.commands.map((c) => (
                    <Command.Item
                      key={c.id}
                      value={c.label}
                      className={cn(c.danger && "danger")}
                      onSelect={runPage(current.owner, c.id, c.duringTap)}
                    >
                      {c.icon} {c.label}
                      {c.hint && <span className="kbd">{c.hint}</span>}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {recent.length > 0 && (
                <Command.Group heading="Recent boxes">
                  {recent.map((b) => (
                    <Command.Item
                      key={b.id}
                      value={`recent ${b.id} ${b.name}`}
                      keywords={[b.name]}
                      onSelect={run(() => navigate(`/${b.id}`))}
                    >
                      <Box className="size-4" />
                      <span className="min-w-0 truncate font-mono">
                        {b.name}
                      </span>
                      <span className="kbd">{timeLeft(b.expiresAt)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Go to">
                <Command.Item onSelect={run(() => navigate("/create"))}>
                  <Plus className="size-4" /> New box
                </Command.Item>
                <Command.Item onSelect={run(() => navigate("/open"))}>
                  <Smartphone className="size-4" /> Open with a code
                </Command.Item>
                <Command.Item onSelect={run(() => navigate("/demo"))}>
                  <PlayCircle className="size-4" /> Try the demo
                </Command.Item>
                <Command.Item onSelect={run(() => navigate("/"))}>
                  <Home className="size-4" /> Home
                </Command.Item>
              </Command.Group>
              <Command.Group heading="Preferences">
                {/* Runs during the tap, since iOS starts audio only from one. */}
                <Command.Item
                  onSelect={() => {
                    toggleSound();
                    onOpenChange(false);
                  }}
                >
                  {soundOn ? (
                    <VolumeX className="size-4" />
                  ) : (
                    <Volume2 className="size-4" />
                  )}
                  {soundOn ? "Turn sounds off" : "Turn sounds on"}
                </Command.Item>
                <Command.Item
                  onSelect={run(() =>
                    setTheme(resolvedTheme === "dark" ? "light" : "dark"),
                  )}
                >
                  {resolvedTheme === "dark" ? (
                    <Sun className="size-4" />
                  ) : (
                    <Moon className="size-4" />
                  )}
                  Switch to {resolvedTheme === "dark" ? "light" : "dark"} theme
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
