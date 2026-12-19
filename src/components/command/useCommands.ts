import {
  createContext,
  useContext,
  useEffect,
  useId,
  type ReactNode,
} from "react";

export interface PageCommand {
  id: string;
  label: string;
  icon: ReactNode;
  /** A keyboard shortcut to show beside the label, such as "N". */
  hint?: string;
  danger?: boolean;
  /** Runs while the tap or key press that chose it is still being handled, as clipboard access requires. */
  duringTap?: boolean;
  run: () => void;
}

export interface PageCommands {
  /** Which mounted page registered them, so a command chosen on one page never runs on another. */
  owner: string;
  heading: string;
  commands: PageCommand[];
}

export interface CommandsValue {
  openMenu: () => void;
  /** The current page's own commands, shown first in the menu. `null` removes `owner`'s. */
  setPageCommands: (owner: string, commands: PageCommands | null) => void;
}

export const CommandsContext = createContext<CommandsValue>({
  openMenu: () => {},
  setPageCommands: () => {},
});

export const useCommands = () => useContext(CommandsContext);

/** Puts a page's commands at the top of the ⌘K menu while the page is shown. */
export function usePageCommands(heading: string, commands: PageCommand[]) {
  const { setPageCommands } = useCommands();
  const owner = useId();
  // Stored without a render, so refreshing the list on every page render costs nothing.
  useEffect(() => setPageCommands(owner, { owner, heading, commands }));
  useEffect(() => () => setPageCommands(owner, null), [owner, setPageCommands]);
}

/** A shortcut label: "⌘K" on Apple devices and "Ctrl K" elsewhere. */
export const shortcut = (key: string) =>
  /Mac|iPhone|iPad/.test(navigator.platform) ? `⌘${key}` : `Ctrl ${key}`;
