import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { BoxView } from "@/components/box/BoxView";
import {
  ErrorScreen,
  ExpiredScreen,
  LoadingScreen,
  LockedScreen,
  NotFoundScreen,
} from "@/components/box/BoxScreens";
import {
  addTextItem,
  ApiError,
  createPairingCode,
  deleteBox,
  deleteItem,
  getBox,
  getBoxMeta,
  reorderItems,
  updateTextItem,
  uploadFileToBox,
  type BoxDetail,
  type BoxItem,
  type BoxMeta,
} from "@/lib/api";
import { inOrder } from "@/lib/box-helpers";

// Keyed by the box ID, so moving between boxes (such as Back from a new box) starts from a clean load.
export default function BoxPage() {
  const { id = "" } = useParams();
  return <BoxRoute key={id} boxId={id} />;
}

function BoxRoute({ boxId }: { boxId: string }) {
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
          setLoadError(
            "Couldn't reach Box. Check your connection and try again.",
          );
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

  const requestCode = useCallback(
    (force: boolean) =>
      createPairingCode(boxId, force ? { force: true } : undefined),
    [boxId],
  );

  // Edits, reorders, and deletes go to the Worker one at a time, in the order they were made, so the last one wins.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback(<T,>(task: () => Promise<T>) => {
    const run = queue.current.then(task);
    queue.current = run.catch(() => {});
    return run;
  }, []);

  // After a failed change, show what the Worker has.
  const resync = useCallback(async () => {
    try {
      const detail = await getBox(boxId);
      setBox(detail);
      setItems(detail.items);
    } catch {
      // The next load or action shows the error.
    }
  }, [boxId]);

  const editText = useCallback(
    (itemId: string, body: string) => {
      setItems((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, body } : i)),
      );
      enqueue(() => updateTextItem(boxId, itemId, body)).catch(
        (err: unknown) => {
          toast.error(
            err instanceof Error ? err.message : "Couldn't save that change.",
          );
          void resync();
        },
      );
    },
    [boxId, enqueue, resync],
  );

  const reorder = useCallback(
    (itemIds: string[]) => {
      setItems((prev) => inOrder(prev, itemIds));
      enqueue(async () => {
        try {
          await reorderItems(boxId, itemIds);
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 409)) throw err;
          // Another device added or deleted an item. Keep this order for the rest, with new items on top, and try once more.
          const detail = await getBox(boxId);
          const ordered = inOrder(detail.items, itemIds);
          setBox(detail);
          setItems(ordered);
          await reorderItems(
            boxId,
            ordered.map((i) => i.id),
          );
        }
      }).catch((err: unknown) => {
        toast.error(
          err instanceof Error ? err.message : "Couldn't save the new order.",
        );
        void resync();
      });
    },
    [boxId, enqueue, resync],
  );

  const removeItem = useCallback(
    async (itemId: string) => {
      try {
        await enqueue(() => deleteItem(boxId, itemId));
      } catch (err) {
        // Already gone, such as when another device deleted it.
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      // The Worker frees the item's storage, so the chips follow its count.
      getBoxMeta(boxId).then(
        (m) =>
          setBox((prev) =>
            prev
              ? { ...prev, bytesUsed: m.bytesUsed, itemCount: m.itemCount }
              : prev,
          ),
        () => {},
      );
    },
    [boxId, enqueue],
  );

  // A note that is a single https link gets its preview in the background. Until it arrives, check every few
  // seconds, a few times; an empty preview means the Worker tried and found nothing.
  const waitingForPreview = items
    .filter(
      (i) =>
        i.kind === "text" &&
        i.linkMeta === null &&
        /^https:\/\/\S+$/i.test(i.body?.trim() ?? ""),
    )
    .map((i) => i.id)
    .join();
  useEffect(() => {
    if (!waitingForPreview || loadState !== "ready") return;
    let tries = 0;
    let timer = 0;
    let live = true;
    const poll = () => {
      timer = window.setTimeout(
        async () => {
          try {
            const detail = await getBox(boxId);
            if (!live) return;
            const meta = new Map(detail.items.map((i) => [i.id, i.linkMeta]));
            setItems((prev) =>
              prev.map((i) =>
                i.linkMeta === null && meta.get(i.id)
                  ? { ...i, linkMeta: meta.get(i.id) ?? null }
                  : i,
              ),
            );
          } catch {
            // Try again on the next round.
          }
          if (live && ++tries < 4) poll();
        },
        2000 * (tries + 1),
      );
    };
    poll();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [boxId, waitingForPreview, loadState]);

  const removeBox = useCallback(async () => {
    await deleteBox(boxId);
    toast.success("Box deleted immediately.");
    navigate("/", { replace: true });
  }, [boxId, navigate]);

  if (loadState === "loading") return <LoadingScreen />;
  if (loadState === "not-found") return <NotFoundScreen />;
  if (loadState === "expired") return <ExpiredScreen />;
  if (loadState === "error") {
    return (
      <ErrorScreen
        message={loadError ?? "Couldn't load the box. Try again."}
        onRetry={triggerReload}
      />
    );
  }
  if (loadState === "locked" && meta && meta.passSalt) {
    return (
      <LockedScreen
        boxId={meta.id}
        name={meta.name}
        passSalt={meta.passSalt}
        onReload={triggerReload}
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
      editText={editText}
      deleteItem={removeItem}
      reorder={reorder}
      requestCode={requestCode}
      deleteBox={removeBox}
      onExpire={onExpire}
    />
  );
}
