import { useCallback, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { BoxView } from "@/components/box/BoxView";
import type { BoxItem } from "@/lib/api";
import { inOrder } from "@/lib/box-helpers";

const NOTES = [
  `# Welcome to Boxjelly!
This is a **demo box** that lives only in this browser tab. Nothing you add here is uploaded.

- Share Markdown notes and links
- Upload images and files up to 50 MB per box
- Move things between devices with no account
- Lock a box with a password, stretched in your browser
- Everything is deleted after 24 hours`,
  `Try it out
- [x] Open the demo
- [ ] Tick this box
- [ ] Drag ⠿ to move a card
- [ ] Press × on a card, then Undo`,
  `# How to add things
1. Type in the box above and press **Add**, or ⌘↵
2. Press **⌘V** or **Ctrl+V** anywhere on the page to paste
3. In a real box, attach files or drop them anywhere on the page`,
  `# Moving between devices
Boxes use unguessable 128-bit links and are **never listed or searchable**.

A real box shows a QR code and a 6-character pairing code. Scan the QR code, or type the code on the home page of your other device.`,
  `https://github.com/saifuddm/boxjelly`,
];

function demoItem(
  body: string,
  createdAt: number,
  id = `demo-${createdAt}`,
): BoxItem {
  return {
    id,
    kind: "text",
    body,
    filename: null,
    mimeType: null,
    sizeBytes: new Blob([body]).size,
    hideContent: false,
    createdAt,
    linkMeta: null,
  };
}

const MAX_ITEMS = 25;

/** The box page with sample notes in local state, so people can try it without making a box. */
export default function DemoPage() {
  const [opened] = useState(() => Date.now());
  // Oldest first, like the API, so the welcome note shows first and new notes go on top.
  const [items, setItems] = useState(() =>
    NOTES.map((n, i) =>
      demoItem(n, opened - (i + 1) * 60e3, `demo-${i}`),
    ).reverse(),
  );

  const addText = useCallback(
    async (text: string) => {
      if (items.length >= MAX_ITEMS) {
        toast.error(`A box holds up to ${MAX_ITEMS} items.`);
        return false;
      }
      setItems((prev) => [...prev, demoItem(text, Date.now())]);
      return true;
    },
    [items.length],
  );

  const editText = useCallback((itemId: string, body: string) => {
    setItems((prev) => prev.map((i) => (i.id === itemId ? { ...i, body } : i)));
  }, []);
  const deleteItem = useCallback(async (itemId: string) => {
    setItems((prev) => prev.filter((i) => i.id !== itemId));
  }, []);
  const reorder = useCallback((itemIds: string[]) => {
    setItems((prev) => inOrder(prev, itemIds));
  }, []);

  return (
    <BoxView
      name="demo"
      passwordProtected={false}
      // Just under 24 hours, so the clock doesn't roll from 24h to 23h59m right after the page opens.
      expiresAt={opened + 24 * 3600e3 - 30e3}
      bytesUsed={items.reduce((s, i) => s + i.sizeBytes, 0)}
      maxBytes={50 * 1024 * 1024}
      maxItems={MAX_ITEMS}
      items={items}
      shareUrl={`${window.location.origin}/demo`}
      addText={addText}
      editText={editText}
      deleteItem={deleteItem}
      reorder={reorder}
      aside={
        <aside className="panel gap-2.5" aria-label="About this demo">
          <h2 className="m-0 text-[15px] font-semibold">This is a demo box</h2>
          <p className="muted m-0">
            It stays in this browser tab, and nothing you add is uploaded. A
            real box also takes files and shows a QR code and pairing code for
            your other devices.
          </p>
          <Link to="/" className="btn pri justify-self-start">
            Make a real box
          </Link>
        </aside>
      }
    />
  );
}
