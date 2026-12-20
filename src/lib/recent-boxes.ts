const STORAGE_KEY = "box:recent";
const MAX = 8;

export interface RecentBox {
  id: string;
  name: string;
  expiresAt: number;
  /** When this device last opened it (ms). Lists saved before this was kept don't have it. */
  openedAt?: number;
}

/** Boxes opened on this device that haven't expired yet, most recent first. */
export function recentBoxes(): RecentBox[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.filter(
      (b): b is RecentBox =>
        typeof b?.id === "string" &&
        typeof b.name === "string" &&
        typeof b.expiresAt === "number" &&
        b.expiresAt > Date.now(),
    );
  } catch {
    return [];
  }
}

function save(list: RecentBox[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    // Storage is full or blocked; the list is a convenience.
  }
}

export function rememberBox(box: RecentBox) {
  save([
    {
      id: box.id,
      name: box.name,
      expiresAt: box.expiresAt,
      openedAt: Date.now(),
    },
    ...recentBoxes().filter((b) => b.id !== box.id),
  ]);
}

export function forgetBox(id: string) {
  save(recentBoxes().filter((b) => b.id !== id));
}
