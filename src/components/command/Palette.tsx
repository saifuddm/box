import type { RefObject } from "react";
import { useNavigate } from "react-router";
import { Command } from "cmdk";
import {
  Home,
  Moon,
  PlayCircle,
  Plus,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { useSfx } from "@/components/motion/useSfx";
import { cn } from "@/lib/utils";
import type { PageCommands } from "./useCommands";

/** The ⌘K menu: this page's commands, places to go, and preferences. */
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
  // Close first, then act, so a command that opens a dialog or moves focus isn't undone by the menu closing.
  const run = (fn: () => void) => () => {
    onOpenChange(false);
    window.setTimeout(fn, 60);
  };
  // A page command runs only if the page that listed it is still the one showing, using its latest action.
  const runPage = (owner: string, id: string) =>
    run(() => {
      const live = page.current;
      if (live?.owner === owner) live.commands.find((c) => c.id === id)?.run();
    });
  // Read while open; the page updates it as it renders.
  const current = open ? page.current : null;

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Command menu"
      overlayClassName="cmdk-overlay"
    >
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
                onSelect={runPage(current.owner, c.id)}
              >
                {c.icon} {c.label}
                {c.hint && <span className="kbd">{c.hint}</span>}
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
          <Command.Item onSelect={run(toggleSound)}>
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
    </Command.Dialog>
  );
}
