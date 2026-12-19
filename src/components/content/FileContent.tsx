import { DownloadIcon, FileIcon, Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";
import { toast } from "sonner";
import { formatBytes, getItemSignedUrl } from "@/lib/api";

interface FileContentProps {
  boxId: string;
  id: string;
  filename: string;
  sizeBytes: number;
}

function FileContent({ boxId, id, filename, sizeBytes }: FileContentProps) {
  const [isDownloading, setIsDownloading] = useState(false);

  async function handleDownloadFile() {
    setIsDownloading(true);
    try {
      const signed = await getItemSignedUrl(boxId, id, { download: true });
      const anchor = document.createElement("a");
      anchor.href = signed.url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch {
      toast.error("Error downloading file. Please try again.");
    } finally {
      setIsDownloading(false);
    }
  }

  return (
    <div id={id} className="bg-card border border-border rounded-md p-2 h-min">
      <div className="flex items-center gap-2 min-w-0 py-1">
        <FileIcon className="w-4 h-4 shrink-0 text-muted-foreground" />
        <button
          type="button"
          onClick={handleDownloadFile}
          className="text-left text-sm truncate hover:text-primary transition-colors underline underline-offset-4 cursor-pointer"
        >
          {filename}
        </button>
      </div>
      <div className="flex items-center justify-between mt-2 gap-2">
        <Button
          variant="outline"
          size="icon"
          className="cursor-pointer hover:text-primary transition-colors"
          onClick={handleDownloadFile}
          disabled={isDownloading}
          aria-label={`Download ${filename}`}
        >
          {isDownloading ? (
            <Loader2 className="animate-spin" />
          ) : (
            <DownloadIcon />
          )}
        </Button>
        <span className="text-xs text-muted-foreground font-mono">
          {formatBytes(sizeBytes)}
        </span>
      </div>
    </div>
  );
}

export default FileContent;
