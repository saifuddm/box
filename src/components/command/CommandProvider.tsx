import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { useLocation } from "react-router";
import { toast } from "sonner";
import { CommandsContext, type PageCommands } from "./useCommands";
import type PaletteModule from "./Palette";

// cmdk loads the first time someone opens the menu, not with the page.
const Palette = lazy<ComponentType<Parameters<typeof PaletteModule>[0]>>(() =>
  import("./Palette").catch(() => ({ default: PaletteUnavailable })),
);

function PaletteUnavailable({
  onOpenChange,
}: Parameters<typeof PaletteModule>[0]) {
  useEffect(() => {
    toast.error("The command menu didn't load. Check your connection.");
    onOpenChange(false);
  }, [onOpenChange]);
  return null;
}

/** Holds the ⌘K menu: its shortcut, its open state, and the current page's commands. */
export function CommandProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const page = useRef<PageCommands | null>(null);
  // The menu has no trigger element, so it remembers what had focus and puts focus back when it closes.
  const returnFocus = useRef<HTMLElement | null>(null);

  const openRef = useRef(false);
  const setMenuOpen = useCallback((next: boolean) => {
    openRef.current = next;
    if (next) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      setLoaded(true);
    } else {
      const el = returnFocus.current;
      returnFocus.current = null;
      if (el?.isConnected) window.setTimeout(() => el.focus());
    }
    setOpen(next);
  }, []);
  const openMenu = useCallback(() => setMenuOpen(true), [setMenuOpen]);
  const setPageCommands = useCallback(
    (owner: string, next: PageCommands | null) => {
      const before = page.current?.owner ?? null;
      // A page unmounting after the next one registered must not remove the new page's commands.
      if (!next && before !== owner) return;
      page.current = next;
      // The menu's commands belong to the page it opened on. When that page goes, so does the menu.
      if ((next?.owner ?? null) !== before && openRef.current)
        setMenuOpen(false);
    },
    [setMenuOpen],
  );

  // Back, Forward, or any other navigation closes the menu too.
  const { key: locationKey } = useLocation();
  useEffect(() => {
    if (openRef.current) setMenuOpen(false);
  }, [locationKey, setMenuOpen]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        setMenuOpen(!openRef.current);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [setMenuOpen]);

  const value = useMemo(
    () => ({ openMenu, setPageCommands }),
    [openMenu, setPageCommands],
  );

  return (
    <CommandsContext.Provider value={value}>
      {children}
      {loaded && (
        <Suspense fallback={null}>
          <Palette open={open} onOpenChange={setMenuOpen} page={page} />
        </Suspense>
      )}
    </CommandsContext.Provider>
  );
}
