import { ClipboardIcon, DownloadIcon, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { toast } from "sonner";
import {
  copyImageToClipboard,
  getMobileClipboardInfo,
} from "@/utils/imageClipboard";
import { formatBytes, getItemSignedUrl } from "@/lib/api";

interface ImageContentProps {
  boxId: string;
  id: string;
  filename: string;
  sizeBytes: number;
  localPreviewUrl?: string;
}

function ImageContent({
  boxId,
  id,
  filename,
  sizeBytes,
  localPreviewUrl,
}: ImageContentProps) {
  const [sourceUrl, setSourceUrl] = useState<string | null>(
    localPreviewUrl ?? null,
  );
  const [isLoading, setIsLoading] = useState(!localPreviewUrl);
  const [error, setError] = useState<string | null>(null);
  const [isCopying, setIsCopying] = useState(false);

  useEffect(() => {
    if (localPreviewUrl) return;
    let active = true;

    getItemSignedUrl(boxId, id)
      .then((signed) => {
        if (!active) return;
        setSourceUrl(signed.url);
        setError(null);
      })
      .catch(() => {
        if (!active) return;
        setError("Error getting picture. Please try again.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [boxId, id, localPreviewUrl]);

  async function handleCopyImage() {
    if (!sourceUrl) return;
    setIsCopying(true);
    const clipboardInfo = getMobileClipboardInfo();

    try {
      await copyImageToClipboard(sourceUrl, {
        onSuccess: () => toast("Image copied to clipboard"),
        onFallback: () =>
          toast("Image URL copied to clipboard", {
            description: "Paste the link to share the image",
          }),
      });
    } catch {
      toast.error("Failed to copy", {
        description:
          clipboardInfo.isMobile && clipboardInfo.requiresHttps
            ? "Clipboard requires HTTPS on mobile"
            : "Please try again",
      });
    } finally {
      setIsCopying(false);
    }
  }

  async function handleDownload() {
    try {
      const signed = await getItemSignedUrl(boxId, id, { download: true });
      const anchor = document.createElement("a");
      anchor.href = signed.url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch {
      toast.error("Could not download image");
    }
  }

  return (
    <div id={id} className="bg-card border border-border rounded-md p-2 h-min">
      <div className="overflow-y-auto relative">
        {isLoading ? (
          <div className="flex justify-center items-center h-32 bg-muted rounded">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : error || !sourceUrl ? (
          <div className="flex justify-center items-center h-32 bg-muted rounded">
            <p className="text-sm text-destructive text-center px-4">
              {error || "Image unavailable"}
            </p>
          </div>
        ) : (
          <div className="relative w-full h-auto">
            <img
              src={sourceUrl}
              alt={filename}
              loading="lazy"
              className="object-cover w-full h-auto rounded"
              onError={() =>
                setError("Error loading picture. Please try again.")
              }
            />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between mt-2 gap-2">
        <div className="flex gap-1.5">
          <Button
            variant="outline"
            size="icon"
            className="cursor-pointer hover:text-primary transition-colors"
            onClick={handleCopyImage}
            disabled={isCopying || isLoading || error !== null}
            aria-label="Copy image"
          >
            {isCopying ? (
              <Loader2 className="animate-spin" />
            ) : (
              <ClipboardIcon />
            )}
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="cursor-pointer hover:text-primary transition-colors"
            onClick={handleDownload}
            disabled={isLoading || error !== null}
            aria-label="Download image"
          >
            <DownloadIcon />
          </Button>
        </div>
        <span className="text-xs text-muted-foreground truncate">
          {filename} (<span className="font-mono">{formatBytes(sizeBytes)}</span>)
        </span>
      </div>
    </div>
  );
}

export default ImageContent;
