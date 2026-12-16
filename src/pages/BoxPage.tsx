import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  InsertContentComponent,
  type ContentType,
} from "@/components/InsertContentComponent";
import { Button } from "@/components/ui/button";
import TextContent from "@/components/content/TextContent";
import ImageContent from "@/components/content/ImageContent";
import FileContent from "@/components/content/FileContent";
import BoxShareButton from "@/components/BoxShareButton";
import { PairingCodeButton } from "@/components/PairingCodeButton";
import PasswordDialog from "@/components/PasswordDialog";
import { HomeIcon, Loader2, PlusCircleIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { containsHtmlElements } from "@/lib/markdown";
import {
  addTextItem,
  ApiError,
  deleteBox,
  formatBytes,
  getBox,
  getBoxMeta,
  inferUploadKind,
  uploadFileToBox,
  type BoxDetail,
  type BoxItem,
  type BoxMeta,
} from "@/lib/api";

const BOX_LIFETIME_MS = 24 * 60 * 60 * 1000;

function isEditablePasteTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]',
    ),
  );
}

function extensionFromMimeType(mimeType: string): string {
  if (!mimeType) return "";
  const ext = mimeType.split("/")[1]?.split("+")[0];
  if (!ext) return "";
  return `.${ext === "jpeg" ? "jpg" : ext}`;
}

function normalizeClipboardFile(file: File, index: number, timestamp: number) {
  const genericNames = new Set(["image.png", "pasted-image.png"]);
  if (file.name && !genericNames.has(file.name.toLowerCase())) {
    return file;
  }
  const prefix =
    inferUploadKind(file) === "image" ? "pasted-image" : "pasted-file";
  const extension = extensionFromMimeType(file.type);
  return new File([file], `${prefix}-${timestamp}-${index}${extension}`, {
    type: file.type || "application/octet-stream",
    lastModified: timestamp,
  });
}

function getClipboardFiles(clipboardData: DataTransfer): File[] {
  const rawFiles = new Map<string, File>();
  Array.from(clipboardData.files).forEach((file) => {
    rawFiles.set(
      `${file.name}-${file.size}-${file.type}-${file.lastModified}`,
      file,
    );
  });
  Array.from(clipboardData.items).forEach((item) => {
    if (item.kind !== "file") return;
    const file = item.getAsFile();
    if (!file) return;
    rawFiles.set(
      `${file.name}-${file.size}-${file.type}-${file.lastModified}`,
      file,
    );
  });
  const ts = Date.now();
  return Array.from(rawFiles.values()).map((file, idx) =>
    normalizeClipboardFile(file, idx, ts),
  );
}

function formatRemainingTime(milliseconds: number): string {
  if (milliseconds <= 0) return "Expired";
  const totalMinutes = Math.ceil(milliseconds / (60 * 1000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m remaining`;
  if (minutes === 0) return `${hours}h remaining`;
  return `${hours}h ${minutes}m remaining`;
}

export default function BoxPage() {
  const { id: boxId = "" } = useParams();
  const navigate = useNavigate();

  const [meta, setMeta] = useState<BoxMeta | null>(null);
  const [box, setBox] = useState<BoxDetail | null>(null);
  const [items, setItems] = useState<BoxItem[]>([]);
  const [localPreviews, setLocalPreviews] = useState<Record<string, string>>(
    {},
  );
  const [loadState, setLoadState] = useState<
    "loading" | "locked" | "ready" | "not-found" | "expired" | "error"
  >("loading");
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());
  const [reloadTick, setReloadTick] = useState(0);
  const isSavingRef = useRef(false);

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

  useEffect(() => {
    const interval = window.setInterval(() => {
      setCurrentTime(Date.now());
    }, 60 * 1000);
    return () => window.clearInterval(interval);
  }, []);

  const saveContent = useCallback(
    async (
      newContent: ContentType[],
      options?: { showDrawerErrors?: boolean },
    ): Promise<boolean> => {
      const showDrawerErrors = options?.showDrawerErrors ?? true;
      if (newContent.length === 0) return true;
      if (isSavingRef.current || !boxId) return false;

      isSavingRef.current = true;
      setIsSubmitting(true);
      setSubmitError(null);

      try {
        const textItem = newContent.find((item) => item.type === "text");
        const imageFiles =
          newContent.find((item) => item.type === "image")?.files ?? [];
        const fileFiles =
          newContent.find((item) => item.type === "file")?.files ?? [];
        const selectedFiles = [...imageFiles, ...fileFiles];

        const addedItems: BoxItem[] = [];
        const newPreviews: Record<string, string> = {};
        const failedUploads: Array<{ name: string; error: string }> = [];

        for (const file of selectedFiles) {
          try {
            const committed = await uploadFileToBox(boxId, file);
            addedItems.push(committed);
            if (committed.kind === "image") {
              newPreviews[committed.id] = URL.createObjectURL(file);
            }
          } catch (err) {
            failedUploads.push({
              name: file.name,
              error:
                err instanceof Error ? err.message : "Upload failed",
            });
          }
        }

        if (addedItems.length > 0) {
          const addedBytes = addedItems.reduce(
            (sum, i) => sum + i.sizeBytes,
            0,
          );
          setLocalPreviews((prev) => ({ ...prev, ...newPreviews }));
          setItems((prev) => [...prev, ...addedItems]);
          setBox((prev) =>
            prev
              ? {
                  ...prev,
                  bytesUsed: prev.bytesUsed + addedBytes,
                  itemCount: prev.itemCount + addedItems.length,
                }
              : prev,
          );
        }

        if (failedUploads.length > 0) {
          const msg = `Failed to upload: ${failedUploads
            .map((f) => `${f.name}: ${f.error}`)
            .join(", ")}`;
          if (showDrawerErrors) setSubmitError(msg);
          return false;
        }

        if (textItem?.data && textItem.data.trim()) {
          const savedText = await addTextItem(boxId, textItem.data.trim());
          setItems((prev) => [...prev, savedText]);
          setBox((prev) =>
            prev ? { ...prev, itemCount: prev.itemCount + 1 } : prev,
          );
        }

        return true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "An unexpected error occurred. Please try again.";
        if (showDrawerErrors) setSubmitError(msg);
        return false;
      } finally {
        isSavingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [boxId],
  );

  // Page-wide paste listener
  useEffect(() => {
    if (loadState !== "ready") return;

    const handlePagePaste = async (event: ClipboardEvent) => {
      if (isDrawerOpen || isSubmitting || isEditablePasteTarget(event.target)) {
        return;
      }

      const clipboardData = event.clipboardData;
      if (!clipboardData) return;

      const pastedFiles = getClipboardFiles(clipboardData);
      const imageFiles = pastedFiles.filter(
        (f) => inferUploadKind(f) === "image",
      );
      const fileFiles = pastedFiles.filter(
        (f) => inferUploadKind(f) === "file",
      );
      const textContent = clipboardData.getData("text/plain").trim();

      if (
        imageFiles.length === 0 &&
        fileFiles.length === 0 &&
        textContent.length === 0
      ) {
        return;
      }

      event.preventDefault();

      if (textContent && containsHtmlElements(textContent)) {
        toast.error(
          "HTML elements are not allowed. Use Markdown syntax instead.",
        );
        return;
      }

      const pastedContent: ContentType[] = [];
      if (imageFiles.length > 0) {
        pastedContent.push({ type: "image", data: null, files: imageFiles });
      }
      if (fileFiles.length > 0) {
        pastedContent.push({ type: "file", data: null, files: fileFiles });
      }
      if (textContent) {
        pastedContent.push({ type: "text", data: textContent });
      }

      const count =
        imageFiles.length + fileFiles.length + (textContent ? 1 : 0);
      const toastId = toast.loading("Adding pasted content...");
      const saved = await saveContent(pastedContent, {
        showDrawerErrors: false,
      });

      if (saved) {
        toast.success(`Added ${count} pasted item${count === 1 ? "" : "s"}`, {
          id: toastId,
        });
      } else {
        toast.error("Could not add pasted content", { id: toastId });
      }
    };

    window.addEventListener("paste", handlePagePaste);
    return () => window.removeEventListener("paste", handlePagePaste);
  }, [loadState, isDrawerOpen, isSubmitting, saveContent]);

  const handleDeleteBox = async () => {
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteBox(boxId);
      toast.success("Box deleted immediately.");
      navigate("/", { replace: true });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not delete this box.";
      setDeleteError(msg);
      toast.error(msg);
    } finally {
      setIsDeleting(false);
    }
  };

  if (loadState === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center font-[family-name:var(--font-geist-mono)]">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (loadState === "not-found" || loadState === "expired") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-8 gap-4 text-center font-[family-name:var(--font-geist-mono)]">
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
      <div className="min-h-screen flex flex-col items-center justify-center p-8 gap-4 text-center font-[family-name:var(--font-geist-mono)]">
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

  const timeRemaining = Math.max(0, box.expiresAt - currentTime);
  const remainingPercent = Math.min(
    100,
    Math.round((timeRemaining / BOX_LIFETIME_MS) * 100),
  );
  const storagePercent = Math.min(
    100,
    Math.round((box.bytesUsed / box.maxBytes) * 100),
  );

  const threeColumns: React.ReactElement[][] = [[], [], []];
  const singleColumn: React.ReactElement[] = [];

  items.forEach((item, index) => {
    let el: React.ReactElement;
    if (item.kind === "text") {
      el = <TextContent key={item.id} id={item.id} content={item.body ?? ""} />;
    } else if (item.kind === "image") {
      el = (
        <ImageContent
          key={item.id}
          boxId={box.id}
          id={item.id}
          filename={item.filename || "image"}
          sizeBytes={item.sizeBytes}
          localPreviewUrl={localPreviews[item.id]}
        />
      );
    } else {
      el = (
        <FileContent
          key={item.id}
          boxId={box.id}
          id={item.id}
          filename={item.filename || "file"}
          sizeBytes={item.sizeBytes}
        />
      );
    }

    threeColumns[index % 3].push(el);
    singleColumn.push(el);
  });

  return (
    <div className="grid grid-rows-[2.5rem_1fr] grid-cols-[1fr_0.25fr] min-h-screen p-8 sm:p-20 gap-4 lg:gap-16 font-[family-name:var(--font-geist-mono)]">
      <div className="flex flex-row space-x-2 items-center min-w-0">
        <Button variant="outline" size="icon" asChild>
          <Link to="/" aria-label="Home">
            <HomeIcon className="w-4 h-4" />
          </Link>
        </Button>
        <h2 className="text-2xl truncate">/{box.name}</h2>
      </div>

      <div id="actions" className="flex gap-2 sticky top-6 justify-end z-10">
        <AlertDialog
          open={isDeleteDialogOpen}
          onOpenChange={(open) => {
            if (!isDeleting) {
              setIsDeleteDialogOpen(open);
              setDeleteError(null);
            }
          }}
        >
          <AlertDialogTrigger asChild>
            <Button
              variant="destructive"
              className="cursor-pointer"
              disabled={isSubmitting || isDeleting}
              size="lg"
              aria-label="Delete box"
            >
              <Trash2Icon />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete /{box.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                This immediately removes the box and all its uploaded files.
                This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {deleteError && (
              <div className="text-sm p-2 border border-destructive rounded bg-destructive/10 text-destructive">
                {deleteError}
              </div>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting}>
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={isDeleting}
                onClick={(event) => {
                  event.preventDefault();
                  void handleDeleteBox();
                }}
                className="bg-destructive text-white hover:bg-destructive/90"
              >
                {isDeleting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  "Delete box"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
          <DrawerTrigger asChild>
            <Button
              variant="default"
              className="cursor-pointer"
              disabled={isSubmitting}
              size="lg"
              aria-label="Open add content drawer"
            >
              <PlusCircleIcon />
            </Button>
          </DrawerTrigger>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>
                {isSubmitting ? "Adding Content" : "Add New Content"}
              </DrawerTitle>
              <DrawerDescription>
                {isSubmitting
                  ? "Uploading directly to storage..."
                  : "Add Markdown notes, images, or files (up to 50 MB per box)."}
              </DrawerDescription>
            </DrawerHeader>
            {isSubmitting ? (
              <div className="px-4 pb-6 flex justify-center items-center flex-1">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <InsertContentComponent
                onSubmit={async (content) => {
                  if (content.length === 0) {
                    setIsDrawerOpen(false);
                    return;
                  }
                  const saved = await saveContent(content);
                  if (saved) setIsDrawerOpen(false);
                }}
                onClose={() => {
                  setIsDrawerOpen(false);
                  setSubmitError(null);
                }}
                submitError={submitError}
              />
            )}
          </DrawerContent>
        </Drawer>

        <PairingCodeButton boxId={box.id} />
        <BoxShareButton boxName={box.name} boxId={box.id} />
      </div>

      <div
        id="content"
        className="grid grid-cols-1 lg:grid-cols-3 gap-2 col-span-2 lg:col-span-1 content-start"
      >
        {items.length === 0 ? (
          <div className="lg:col-span-3 rounded-lg border border-dashed border-border p-10 text-center text-muted-foreground">
            <p className="text-sm">This box is empty.</p>
            <p className="text-xs mt-1">
              Click <strong>+</strong> or press <strong>Ctrl+V / ⌘V</strong>{" "}
              anywhere on the page to paste text, images, or files.
            </p>
          </div>
        ) : (
          <>
            <div className="flex-col gap-2 hidden lg:flex">
              {threeColumns[0]}
            </div>
            <div className="flex-col gap-2 hidden lg:flex">
              {threeColumns[1]}
            </div>
            <div className="flex-col gap-2 hidden lg:flex">
              {threeColumns[2]}
            </div>
            <div className="flex flex-col gap-2 lg:hidden">{singleColumn}</div>
          </>
        )}
      </div>

      <div className="col-span-2 lg:col-span-1 rounded-lg border bg-background/80 p-4 text-sm text-muted-foreground shadow-xs h-fit space-y-4">
        <div className="flex flex-col gap-1.5">
          <p className="text-wrap">
            <span className="block text-xs">Created at:</span>
            <span className="block text-foreground">
              {new Date(box.createdAt).toLocaleString()}
            </span>
          </p>
          <p className="font-medium text-foreground whitespace-nowrap">
            {formatRemainingTime(timeRemaining)}
          </p>
          <div
            className="h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Box time remaining"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={remainingPercent}
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-500"
              style={{ width: `${remainingPercent}%` }}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5 pt-2 border-t border-border">
          <div className="flex justify-between text-xs">
            <span>Storage</span>
            <span className="text-foreground">
              {formatBytes(box.bytesUsed)} / {formatBytes(box.maxBytes)}
            </span>
          </div>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Box storage used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={storagePercent}
          >
            <div
              className="h-full rounded-full bg-sapphire transition-[width] duration-500"
              style={{ width: `${storagePercent}%` }}
            />
          </div>
          <p className="text-xs">
            Items: {items.length} / {box.maxItems}
          </p>
        </div>

        <p className="text-xs">
          Boxes expire 24 hours after creation and are removed automatically.
        </p>
      </div>
    </div>
  );
}
