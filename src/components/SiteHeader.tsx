import type { ReactNode } from "react";
import { Link } from "react-router";
import { Search, Volume2, VolumeX } from "lucide-react";
import { BoxIcon } from "@/components/BoxIcon";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useSfx } from "@/components/motion/useSfx";
import { shortcut, useCommands } from "@/components/command/useCommands";

/** A quiet text link for the header, hidden on phones where the footer carries the same links. */
export function HeaderLink({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="hidden rounded-md px-1.5 text-sm text-sub no-underline hover:text-text focus-visible:outline-2 focus-visible:outline-mauve sm:inline"
    >
      {children}
    </Link>
  );
}

/** The bar every screen shares: the logo, page links, and the sound and theme toggles. */
export function SiteHeader({ children }: { children?: ReactNode }) {
  const { soundOn, toggleSound } = useSfx();
  const { openMenu } = useCommands();
  return (
    <header className="flex h-[72px] items-center gap-3">
      <Link
        to="/"
        className="flex items-center gap-2.5 rounded-lg text-[17px] font-semibold text-text no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mauve"
      >
        <span className="tile">
          <BoxIcon size={32} />
        </span>
        Boxjelly
      </Link>
      <span className="flex-1" />
      {children}
      <button
        type="button"
        className="kbar"
        aria-label="Open command menu"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={openMenu}
      >
        <Search className="size-4" />
        <span className="hidden sm:inline">Commands</span>
        <span className="kbd hidden sm:inline">{shortcut("K")}</span>
      </button>
      <button
        type="button"
        className={soundOn ? "btn ic on" : "btn ic"}
        aria-pressed={soundOn}
        aria-label="Sounds"
        title={soundOn ? "Sounds on" : "Sounds off"}
        onClick={toggleSound}
      >
        {soundOn ? (
          <Volume2 className="size-4" />
        ) : (
          <VolumeX className="size-4" />
        )}
      </button>
      <ThemeToggle />
    </header>
  );
}
