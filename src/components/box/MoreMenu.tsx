import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

export type MenuItem = {
  label: string;
  icon: ReactNode;
  danger?: boolean;
  separatorBefore?: boolean;
  run: () => void;
};

/** The box's "more" button and its menu. Escape and clicks outside close it; arrow keys move between items. */
export function MoreMenu({
  items,
  buttonRef,
}: {
  items: MenuItem[];
  /** For returning focus to the button, such as after a dialog the menu opened closes. */
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const ownButton = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? ownButton;
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const outside = (e: PointerEvent) => {
      if (
        !menu.current?.contains(e.target as Node) &&
        !button.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, button]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        className={cn("btn ic", open && "on")}
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <MoreHorizontal className="size-4" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={menu}
            role="menu"
            aria-label="More actions"
            className="absolute top-[46px] right-0 z-30 grid w-[230px] origin-top-right rounded-xl bg-surface p-1.5 shadow-[0_0_0_1px_var(--line),0_14px_30px_-10px_rgb(0_0_0/.3)]"
            initial={{ opacity: 0, scale: 0.95, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.14 }}
            onKeyDown={(e) => {
              const all = [
                ...(menu.current?.querySelectorAll<HTMLButtonElement>(
                  "[role=menuitem]",
                ) ?? []),
              ];
              const i = all.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              if (e.key === "Escape") {
                e.preventDefault();
                close(true);
              } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                all[
                  (i + (e.key === "ArrowDown" ? 1 : all.length - 1)) %
                    all.length
                ]?.focus();
              } else if (e.key === "Tab") {
                close(false);
              }
            }}
          >
            {items.map((item) => (
              <div key={item.label} className="contents">
                {item.separatorBefore && (
                  <div className="my-1 h-px bg-line" role="separator" />
                )}
                <button
                  type="button"
                  role="menuitem"
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-[9px] text-left text-sm hover:bg-chip focus-visible:bg-chip focus-visible:outline-none",
                    item.danger ? "text-red" : "text-text",
                  )}
                  onClick={() => {
                    close(false);
                    item.run();
                  }}
                >
                  {item.icon}
                  {item.label}
                </button>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
