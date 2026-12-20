import { copyText } from "@/lib/box-helpers";

/**
 * Copies the image at `imageUrl` to the clipboard as a PNG, converting other formats through a canvas. Where the
 * browser can't copy images, it copies the URL instead and calls `onFallback`. Throws when neither works.
 */
export async function copyImageToClipboard(
  imageUrl: string,
  { onFallback }: { onFallback?: () => void } = {},
): Promise<void> {
  // The Clipboard API exists only on secure pages, such as https and localhost.
  if (navigator.clipboard && window.ClipboardItem) {
    try {
      const response = await fetch(imageUrl, {
        mode: "cors",
        credentials: "omit",
      });
      if (!response.ok) {
        throw new Error(`Failed to fetch image: ${response.statusText}`);
      }
      const blob = await response.blob();
      if (!blob.type.startsWith("image/")) {
        throw new Error(`Unsupported image format: ${blob.type}`);
      }
      // PNG is the one image type every browser's clipboard accepts, so it goes as is.
      if (blob.type === "image/png") {
        try {
          await navigator.clipboard.write([
            new ClipboardItem({ "image/png": blob }),
          ]);
          return;
        } catch {
          // Redraw it through a canvas below.
        }
      }
      // Phones get a smaller canvas, since large ones can run out of memory.
      const isMobile =
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
          navigator.userAgent,
        );
      const png = await convertImageToPng(imageUrl, isMobile ? 1024 : 2048);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      return;
    } catch (error) {
      console.error("Error copying image to clipboard:", error);
    }
  }

  if (!(await copyText(imageUrl))) {
    throw new Error("All clipboard copy methods failed");
  }
  onFallback?.();
}

/** Redraws an image as a PNG on a white background, scaled down to fit within `maxSize` pixels. */
function convertImageToPng(imageUrl: string, maxSize: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("Failed to get canvas context"));
      return;
    }
    const img = document.createElement("img");
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const scale = Math.min(
          1,
          maxSize / img.naturalWidth,
          maxSize / img.naturalHeight,
        );
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        // White under transparent images, so they don't paste onto black.
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) =>
            blob
              ? resolve(blob)
              : reject(new Error("Failed to convert image to PNG blob")),
          "image/png",
        );
      } catch (canvasError) {
        // toBlob throws when the image came from another site without CORS.
        reject(new Error(`Canvas operation failed: ${canvasError}`));
      }
    };
    img.onerror = () =>
      reject(
        new Error(
          "Failed to load image for conversion. This may be due to CORS restrictions.",
        ),
      );
    img.src = imageUrl;
  });
}
