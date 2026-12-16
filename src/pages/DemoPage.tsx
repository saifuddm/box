import { useState } from "react";
import { Link } from "react-router";
import { HomeIcon, PlusCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { InsertContentComponent } from "@/components/InsertContentComponent";
import TextContent from "@/components/content/TextContent";
import BoxShareButton from "@/components/BoxShareButton";

const INITIAL_DEMO_ITEMS = [
  {
    id: "demo-1",
    content: `# Welcome to Box!
This is an interactive **local Demo sandbox** showing how Box works without touching the database.

- Share Markdown notes and links
- Upload images and files up to 50 MB per box
- Collaborate across devices with no accounts
- Optional browser-stretched passwords
- Auto-cleanup after 24 hours`,
  },
  {
    id: "demo-2",
    content: `# How to Add Content
To add content to any box:
1. Click the **+** button
2. Type Markdown or paste from your clipboard
3. Or press **Ctrl+V / ⌘V** directly on a box page to paste notes, screenshots, or files

All items arrange automatically in a 3-column layout.`,
  },
  {
    id: "demo-3",
    content: `# Privacy & Moving Between Devices
- Boxes use unguessable 128-bit links and are **never publicly searchable**
- Click the **key icon** inside any real box to generate a 10-minute 6-character **Pairing Code** and open it at \`/open\` on another device
- Or click **Share** to copy the link and display a QR code`,
  },
  {
    id: "demo-4",
    content: `# Try It Out
Click the **+** button above to add a Markdown card right here in your browser, or head to [Create Box](/create) to start a real 24-hour box.`,
  },
];

export default function DemoPage() {
  const [items, setItems] = useState(INITIAL_DEMO_ITEMS);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const threeColumns: React.ReactElement[][] = [[], [], []];
  const singleColumn: React.ReactElement[] = [];

  items.forEach((item, idx) => {
    const el = <TextContent key={item.id} id={item.id} content={item.content} />;
    threeColumns[idx % 3].push(el);
    singleColumn.push(el);
  });

  return (
    <div className="grid grid-rows-[2.5rem_1fr] grid-cols-[1fr_0.25fr] min-h-screen p-8 sm:p-20 gap-4 lg:gap-16 font-[family-name:var(--font-geist-mono)]">
      <div className="flex flex-row space-x-2 items-center">
        <Button variant="outline" size="icon" asChild>
          <Link to="/" aria-label="Home">
            <HomeIcon className="w-4 h-4" />
          </Link>
        </Button>
        <h2 className="text-2xl">/demo</h2>
      </div>

      <div id="actions" className="flex gap-2 sticky top-6 justify-end z-10">
        <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
          <DrawerTrigger asChild>
            <Button variant="default" className="cursor-pointer" size="lg">
              <PlusCircleIcon />
            </Button>
          </DrawerTrigger>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>Try Adding a Note</DrawerTitle>
              <DrawerDescription>
                Changes in this demo stay only in your browser tab.
              </DrawerDescription>
            </DrawerHeader>
            <InsertContentComponent
              allowFiles={false}
              onSubmit={(content) => {
                const text = content.find((c) => c.type === "text")?.data;
                if (text) {
                  setItems((prev) => [
                    ...prev,
                    { id: `demo-${Date.now()}`, content: text },
                  ]);
                }
                setIsDrawerOpen(false);
              }}
              onClose={() => setIsDrawerOpen(false)}
            />
          </DrawerContent>
        </Drawer>
        <BoxShareButton boxName="demo" boxId="demo" />
      </div>

      <div
        id="content"
        className="grid grid-cols-1 lg:grid-cols-3 gap-2 col-span-2 lg:col-span-1 content-start"
      >
        <div className="flex-col gap-2 hidden lg:flex">{threeColumns[0]}</div>
        <div className="flex-col gap-2 hidden lg:flex">{threeColumns[1]}</div>
        <div className="flex-col gap-2 hidden lg:flex">{threeColumns[2]}</div>
        <div className="flex flex-col gap-2 lg:hidden">{singleColumn}</div>
      </div>

      <div className="col-span-2 lg:col-span-1 rounded-lg border bg-background/80 p-4 text-sm text-muted-foreground shadow-xs h-fit space-y-3">
        <p className="font-medium text-foreground">Static Demo Sandbox</p>
        <p className="text-xs">
          Nothing added here is uploaded or stored on the server.
        </p>
        <Button asChild className="w-full">
          <Link to="/create">Create a Real Box</Link>
        </Button>
      </div>
    </div>
  );
}
