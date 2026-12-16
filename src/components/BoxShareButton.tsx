import { Button } from "./ui/button";
import { ShareIcon } from "lucide-react";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";

interface BoxShareButtonProps {
  boxName: string;
  boxId: string;
}

function BoxShareButton({ boxName, boxId }: BoxShareButtonProps) {
  function handleShare(): void {
    const url = `${window.location.origin}/${boxId}`;
    const shareData = {
      title: `${boxName} - Box`,
      text: `Check out this box: ${boxName}`,
      url,
    };

    if (navigator.share) {
      navigator.share(shareData).catch(() => {
        fallbackToClipboard(url);
      });
    } else {
      fallbackToClipboard(url);
    }
  }

  function fallbackToClipboard(url: string): void {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(url)
        .then(() => {
          toast("Box link copied to clipboard", {
            description: "Share with your other devices or friends",
          });
          toast(<QRCodeSVG value={url} size={160} />, {
            duration: 6000,
          });
        })
        .catch(() => {
          fallbackCopyToClipboard(url);
        });
    } else {
      fallbackCopyToClipboard(url);
    }
  }

  function fallbackCopyToClipboard(url: string): void {
    const textArea = document.createElement("textarea");
    textArea.value = url;
    textArea.style.position = "fixed";
    textArea.style.left = "-999999px";
    textArea.style.top = "-999999px";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();

    try {
      document.execCommand("copy");
      toast("Box link copied to clipboard");
    } catch (error) {
      console.error("Failed to copy link:", error);
    }

    document.body.removeChild(textArea);
  }

  return (
    <Button
      variant="outline"
      className="cursor-pointer"
      size="lg"
      onClick={handleShare}
      aria-label="Share box link and QR code"
    >
      <ShareIcon />
    </Button>
  );
}

export default BoxShareButton;
