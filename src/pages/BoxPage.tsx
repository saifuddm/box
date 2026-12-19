import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import PasswordDialog from "@/components/PasswordDialog";
import { BoxView } from "@/components/box/BoxView";
import {
  addTextItem,
  ApiError,
  createPairingCode,
  deleteBox,
  getBox,
  getBoxMeta,
  uploadFileToBox,
  type BoxDetail,
  type BoxItem,
  type BoxMeta,
} from "@/lib/api";

export default function BoxPage() {
  const { id: boxId = "" } = useParams();
  const navigate = useNavigate();

  const [meta, setMeta] = useState<BoxMeta | null>(null);
  const [box, setBox] = useState<BoxDetail | null>(null);
  const [items, setItems] = useState<BoxItem[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [loadState, setLoadState] = useState<
    "loading" | "locked" | "ready" | "not-found" | "expired" | "error"
  >("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!boxId) {
        if (active) setLoadState("not-found");
        return;
      }

      try {
        const boxMeta = await getBoxMeta(boxId);
        if (!active) return;
        setMeta(boxMeta);

        if (boxMeta.passwordProtected && !boxMeta.authenticated) {
          setLoadState("locked");
          return;
        }

        const detail = await getBox(boxId);
        if (!active) return;
        setBox(detail);
        setItems(detail.items);
        setLoadState("ready");
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError) {
          if (err.status === 404) {
            setLoadState("not-found");
            return;
          }
          if (err.status === 410) {
            setLoadState("expired");
            return;
          }
          if (err.status === 401) {
            setLoadState("locked");
            return;
          }
          setLoadError(err.message);
        } else {
          setLoadError("Could not load box. Please try again.");
        }
        setLoadState("error");
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [boxId, reloadTick]);

  const triggerReload = useCallback(() => {
    setLoadState("loading");
    setLoadError(null);
    setReloadTick((n) => n + 1);
  }, []);

  // The countdown runs on this device's clock, which can be ahead of the server's. When it reaches zero, ask the
  // server once, and keep asking with growing gaps while the box is still live, without reloading the page.
  const stopExpiryCheck = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stopExpiryCheck.current?.();
      stopExpiryCheck.current = null;
    },
    [boxId],
  );
  const onExpire = useCallback(() => {
    if (stopExpiryCheck.current) return;
    let stopped = false;
    let timer = 0;
    let delay = 5000;
    stopExpiryCheck.current = () => {
      stopped = true;
      window.clearTimeout(timer);
    };
    const check = async () => {
      try {
        await getBoxMeta(boxId);
      } catch (err) {
        if (stopped) return;
        if (
          err instanceof ApiError &&
          (err.status === 410 || err.status === 404)
        ) {
          setLoadState(err.status === 410 ? "expired" : "not-found");
          return;
        }
      }
      if (stopped) return;
      timer = window.setTimeout(check, delay);
      delay = Math.min(delay * 2, 60_000);
    };
    void check();
  }, [boxId]);

  const addItems = useCallback((added: BoxItem[]) => {
    setItems((prev) => [...prev, ...added]);
    setBox((prev) =>
      prev
        ? {
            ...prev,
            // The Worker counts only uploads toward storage, not notes.
            bytesUsed:
              prev.bytesUsed +
              added.reduce(
                (s, i) => s + (i.kind === "text" ? 0 : i.sizeBytes),
                0,
              ),
            itemCount: prev.itemCount + added.length,
          }
        : prev,
    );
  }, []);

  const addText = useCallback(
    async (text: string) => {
      try {
        addItems([await addTextItem(boxId, text)]);
        return true;
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Couldn't add that note.",
        );
        return false;
      }
    },
    [boxId, addItems],
  );

  // Uploads go one at a time, so each file's 3-step upload finishes before the next starts.
  const addFiles = useCallback(
    async (files: File[]) => {
      const toastId = toast.loading(
        files.length === 1
          ? `Uploading ${files[0].name}…`
          : `Uploading ${files.length} files…`,
      );
      const failed: string[] = [];
      for (const file of files) {
        try {
          const item = await uploadFileToBox(boxId, file);
          if (item.kind === "image") {
            const url = URL.createObjectURL(file);
            setPreviews((prev) => ({ ...prev, [item.id]: url }));
          }
          addItems([item]);
        } catch (err) {
          failed.push(
            `${file.name}: ${err instanceof Error ? err.message : "upload failed"}`,
          );
        }
      }
      if (failed.length) {
        toast.error(`Couldn't upload ${failed.join("; ")}`, { id: toastId });
        return false;
      }
      toast.success(
        files.length === 1 ? "Added" : `Added ${files.length} files`,
        { id: toastId },
      );
      return true;
    },
    [boxId, addItems],
  );

  const requestCode = useCallback(() => createPairingCode(boxId), [boxId]);

  const removeBox = useCallback(async () => {
    await deleteBox(boxId);
    toast.success("Box deleted immediately.");
    navigate("/", { replace: true });
  }, [boxId, navigate]);

  if (loadState === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 motion-safe:animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (loadState === "not-found" || loadState === "expired") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-8 gap-4 text-center">
        <h1 className="text-3xl font-bold">
          {loadState === "expired" ? "Box Expired" : "Box Not Found"}
        </h1>
        <p className="text-muted-foreground max-w-md">
          {loadState === "expired"
            ? "This box passed its 24-hour lifetime and is no longer accessible."
            : "This box does not exist or has already been deleted."}
        </p>
        <div className="flex gap-3 mt-2">
          <Button asChild>
            <Link to="/create">Create New Box</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/">Home</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-8 gap-4 text-center">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="text-muted-foreground">{loadError}</p>
        <Button onClick={triggerReload}>Retry</Button>
      </div>
    );
  }

  if (loadState === "locked" && meta && meta.passSalt) {
    return (
      <PasswordDialog
        boxId={meta.id}
        boxName={meta.name}
        passSalt={meta.passSalt}
        onUnlocked={triggerReload}
      />
    );
  }

  if (!box) return null;

  return (
    <BoxView
      name={box.name}
      passwordProtected={box.passwordProtected}
      expiresAt={box.expiresAt}
      bytesUsed={box.bytesUsed}
      maxBytes={box.maxBytes}
      maxItems={box.maxItems}
      items={items}
      shareUrl={`${window.location.origin}/${box.id}`}
      boxId={box.id}
      previews={previews}
      addText={addText}
      addFiles={addFiles}
      requestCode={requestCode}
      deleteBox={removeBox}
      onExpire={onExpire}
    />
  );
}
