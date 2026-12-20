import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { BoxView } from "@/components/box/BoxView";
import { HandoffScreen } from "@/components/box/HandoffScreen";
import { PullToRefresh } from "@/components/motion/PullToRefresh";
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
import { forgetBox, rememberBox } from "@/lib/recent-boxes";

/**
 * The Worker's items in this page's order, with new ones at the newest end. Notes with a save still on its way keep
 * this page's text; every other item takes the Worker's, which may be newer. Items the Worker no longer has are dropped.
 */
function mergeSnapshot(
  server: BoxItem[],
  local: BoxItem[],
  saving: ReadonlyMap<string, number>,
): BoxItem[] {
  const mine = new Map(local.map((i) => [i.id, i]));
  const merged = server.map((s) => {
    const l = mine.get(s.id);
    return l && saving.has(s.id) ? { ...s, body: l.body } : s;
  });
  return inOrder(
    merged,
    local.map((i) => i.id),
  );
}

// Keyed by the box ID, so moving between boxes (such as Back from a new box) starts from a clean load.
export default function BoxPage() {
  const { id = "" } = useParams();
  return <BoxRoute key={id} boxId={id} />;
}

function BoxRoute({ boxId }: { boxId: string }) {
  const navigate = useNavigate();
  // Sharing to Boxjelly lands here with ?handoff, which opens on the full-size QR and pairing code.
  const [params, setParams] = useSearchParams();
  const handoff = params.has("handoff");
  const endHandoff = useCallback(
    () => setParams({}, { replace: true }),
    [setParams],
  );

  const [meta, setMeta] = useState<BoxMeta | null>(null);
  const [box, setBox] = useState<BoxDetail | null>(null);
  const [items, setItems] = useState<BoxItem[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  // The items as they are after an upload finishes, for putting a replacement in place.
  const itemsNow = useRef(items);
  useEffect(() => {
    itemsNow.current = items;
  });
  const [loadState, setLoadState] = useState<
    "loading" | "locked" | "ready" | "not-found" | "expired" | "error"
  >("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  /** Counts changes made on this page, so a refetch can tell whether it's already out of date. */
  const changes = useRef(0);
  /** Saves of each note's text not yet answered, by item ID. */
  const saving = useRef(new Map<string, number>());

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
        rememberBox(detail);
        setItems(detail.items);
        setLoadState("ready");
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError) {
          if (err.status === 404) {
            forgetBox(boxId);
            setLoadState("not-found");
            return;
          }
          if (err.status === 410) {
            forgetBox(boxId);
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
            "Couldn't reach Boxjelly. Check your connection and try again.",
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
          forgetBox(boxId);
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

  // A refetch made while an add was in flight can already hold the new item, so adds skip IDs the page has.
  const addItems = useCallback((added: BoxItem[]) => {
    changes.current++;
    setItems((prev) => {
      const have = new Set(prev.map((i) => i.id));
      return [...prev, ...added.filter((i) => !have.has(i.id))];
    });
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

  // One code request at a time, from the card, menu, and ⌘K alike, so the code the page shows last is the one the
  // Worker made last.
  const codeQueue = useRef<Promise<unknown>>(Promise.resolve());
  const requestCode = useCallback(
    (force: boolean) => {
      const run = codeQueue.current.then(() =>
        createPairingCode(boxId, force ? { force: true } : undefined),
      );
      codeQueue.current = run.catch(() => {});
      return run;
    },
    [boxId],
  );

  // Edits, reorders, and deletes go to the Worker one at a time, in the order they were made, so the last one wins.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback(<T,>(task: () => Promise<T>) => {
    const run = queue.current.then(task);
    queue.current = run.catch(() => {});
    return run;
  }, []);

  // After a failed change, show what the Worker has. It waits for the changes already queued, and starts over if
  // another change is made while it loads, so it never undoes one.
  const resync = useCallback(() => {
    const load = async () => {
      const seen = changes.current;
      const detail = await getBox(boxId);
      if (seen !== changes.current) {
        void enqueue(load).catch(() => {});
        return;
      }
      setBox(detail);
      setItems(detail.items);
    };
    // When it fails too, the next load or action shows the error.
    enqueue(load).catch(() => {});
  }, [boxId, enqueue]);

  // Pull to refresh: fold in what other devices added, changed, or deleted, after this page's queued changes, and
  // without undoing note saves still on their way.
  const refresh = useCallback(async () => {
    try {
      const detail = await enqueue(() => getBox(boxId));
      const keep = new Map(saving.current);
      setBox(detail);
      setItems((prev) => mergeSnapshot(detail.items, prev, keep));
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 410 || err.status === 404)
      ) {
        forgetBox(boxId);
        setLoadState(err.status === 410 ? "expired" : "not-found");
        return;
      }
      toast.error(
        err instanceof Error ? err.message : "Couldn't refresh the box.",
      );
    }
  }, [boxId, enqueue]);

  const editText = useCallback(
    (itemId: string, body: string) => {
      changes.current++;
      setItems((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, body } : i)),
      );
      const pending = saving.current;
      pending.set(itemId, (pending.get(itemId) ?? 0) + 1);
      enqueue(() => updateTextItem(boxId, itemId, body))
        .finally(() => {
          const left = (pending.get(itemId) ?? 1) - 1;
          if (left) pending.set(itemId, left);
          else pending.delete(itemId);
        })
        .catch((err: unknown) => {
          toast.error(
            err instanceof Error ? err.message : "Couldn't save that change.",
          );
          resync();
        });
    },
    [boxId, enqueue, resync],
  );

  const reorder = useCallback(
    (itemIds: string[]) => {
      changes.current++;
      setItems((prev) => inOrder(prev, itemIds));
      enqueue(async () => {
        try {
          await reorderItems(boxId, itemIds);
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 409)) throw err;
          // Another device added or deleted an item. Save this order for the items left, with new ones on top, and
          // fold the Worker's list into the page without undoing saves still on their way.
          const detail = await getBox(boxId);
          const keep = new Map(saving.current);
          setItems((prev) => mergeSnapshot(detail.items, prev, keep));
          await reorderItems(
            boxId,
            inOrder(detail.items, itemIds).map((i) => i.id),
          );
        }
      }).catch((err: unknown) => {
        toast.error(
          err instanceof Error ? err.message : "Couldn't save the new order.",
        );
        resync();
      });
    },
    [boxId, enqueue, resync],
  );

  // The new file is uploaded as its own item, takes the old one's place in the list, and the old one is deleted.
  const replaceFile = useCallback(
    async (itemId: string, file: File) => {
      const toastId = toast.loading(`Saving ${file.name}…`);
      try {
        const item = await uploadFileToBox(boxId, file);
        if (item.kind === "image") {
          const url = URL.createObjectURL(file);
          setPreviews((prev) => ({ ...prev, [item.id]: url }));
        }
        const list = itemsNow.current.filter((i) => i.id !== item.id);
        const at = list.findIndex((i) => i.id === itemId);
        // Deleted meanwhile, such as on another device: the new one goes on top.
        if (at < 0) list.push(item);
        else list[at] = item;
        changes.current++;
        setItems(list);
        try {
          await enqueue(() => deleteItem(boxId, itemId));
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 404)) throw err;
        }
        reorder(list.map((i) => i.id));
        toast.success("Saved", { id: toastId });
        return true;
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : `Couldn't save ${file.name}.`,
          { id: toastId },
        );
        resync();
        return false;
      }
    },
    [boxId, enqueue, reorder, resync],
  );

  const removeItem = useCallback(
    async (itemId: string) => {
      try {
        await enqueue(() => deleteItem(boxId, itemId));
      } catch (err) {
        // Already gone, such as when another device deleted it.
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      changes.current++;
      setItems((prev) => prev.filter((i) => i.id !== itemId));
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
    forgetBox(boxId);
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

  const shareUrl = `${window.location.origin}/${box.id}`;
  if (handoff) {
    return (
      <HandoffScreen
        boxId={box.id}
        name={box.name}
        url={shareUrl}
        items={items}
        expiresAt={box.expiresAt}
        openedBefore={meta?.openedElsewhereAt ?? null}
        requestCode={requestCode}
        onDone={endHandoff}
      />
    );
  }

  return (
    <PullToRefresh onRefresh={refresh}>
      <BoxView
        name={box.name}
        passwordProtected={box.passwordProtected}
        expiresAt={box.expiresAt}
        // The Worker counts uploads toward storage, not notes, so this matches its total for the items shown.
        bytesUsed={items.reduce(
          (s, i) => s + (i.kind === "text" ? 0 : i.sizeBytes),
          0,
        )}
        maxBytes={box.maxBytes}
        maxItems={box.maxItems}
        items={items}
        shareUrl={shareUrl}
        boxId={box.id}
        previews={previews}
        addText={addText}
        addFiles={addFiles}
        replaceFile={replaceFile}
        editText={editText}
        deleteItem={removeItem}
        reorder={reorder}
        requestCode={requestCode}
        deleteBox={removeBox}
        onExpire={onExpire}
      />
    </PullToRefresh>
  );
}
