import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Clipboard, Upload, X, Plus, FileIcon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { DrawerFooter } from "@/components/ui/drawer";
import { containsHtmlElements } from "@/lib/markdown";
import { inferUploadKind } from "@/lib/api";

interface FileType {
  file: File;
  preview: string;
  id: string;
}

export interface ContentType {
  type: "text" | "image" | "file";
  data: string | null;
  files?: File[];
}

interface InsertContentComponentProps {
  onSubmit?: (content: ContentType[]) => void;
  onClose?: () => void;
  submitError?: string | null;
  allowFiles?: boolean;
}

function InsertContentComponent({
  onSubmit,
  onClose,
  submitError,
  allowFiles = true,
}: InsertContentComponentProps) {
  const [textContent, setTextContent] = useState("");
  const [textValidationError, setTextValidationError] = useState<string | null>(
    null,
  );
  const [imageFiles, setImageFiles] = useState<FileType[]>([]);
  const [fileFiles, setFileFiles] = useState<FileType[]>([]);
  const [showEmptyContentDialog, setShowEmptyContentDialog] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handlePasteText = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setTextContent(text);
      setTextValidationError(null);
    } catch {
      alert("Unable to access clipboard. Please paste manually using Ctrl+V");
    }
  };

  const handlePasteImage = async () => {
    try {
      const clipboardItems = await navigator.clipboard.read();

      for (const clipboardItem of clipboardItems) {
        for (const type of clipboardItem.types) {
          if (type.startsWith("image/")) {
            const blob = await clipboardItem.getType(type);
            const ext = type.split("/")[1]?.split("+")[0] || "png";
            const file = new File([blob], `pasted-image.${ext}`, { type });
            const previewUrl = URL.createObjectURL(blob);
            const entry: FileType = {
              file,
              preview: previewUrl,
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
            };
            if (inferUploadKind(file) === "image") {
              setImageFiles((prev) => [...prev, entry]);
            } else {
              setFileFiles((prev) => [...prev, entry]);
            }
            return;
          }
        }
      }

      alert("No image found in clipboard");
    } catch {
      alert(
        "Unable to access clipboard for images. Please use the upload button instead.",
      );
    }
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files) return;

    const newImageFiles: FileType[] = [];
    const newFileFiles: FileType[] = [];

    Array.from(files).forEach((file) => {
      const previewUrl = URL.createObjectURL(file);
      const entry: FileType = {
        file,
        preview: previewUrl,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      };
      if (inferUploadKind(file) === "image") {
        newImageFiles.push(entry);
      } else {
        newFileFiles.push(entry);
      }
    });

    if (newImageFiles.length > 0) {
      setImageFiles((prev) => [...prev, ...newImageFiles]);
    }
    if (newFileFiles.length > 0) {
      setFileFiles((prev) => [...prev, ...newFileFiles]);
    }
  };

  const handleRemoveImage = (id: string) => {
    setImageFiles((prev) => {
      const target = prev.find((img) => img.id === id);
      if (target) URL.revokeObjectURL(target.preview);
      return prev.filter((img) => img.id !== id);
    });
  };

  const handleRemoveFile = (id: string) => {
    setFileFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) URL.revokeObjectURL(target.preview);
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleSubmit = () => {
    const content: ContentType[] = [];

    if (imageFiles.length > 0) {
      content.push({
        type: "image",
        data: null,
        files: imageFiles.map((f) => f.file),
      });
    }

    if (fileFiles.length > 0) {
      content.push({
        type: "file",
        data: null,
        files: fileFiles.map((f) => f.file),
      });
    }

    const trimmedText = textContent.trim();
    if (trimmedText) {
      if (containsHtmlElements(trimmedText)) {
        setTextValidationError(
          "HTML elements are not allowed. Use Markdown syntax instead.",
        );
        return;
      }
      setTextValidationError(null);
      content.push({ type: "text", data: trimmedText });
    }

    if (content.length === 0) {
      setShowEmptyContentDialog(true);
      return;
    }
    onSubmit?.(content);
  };

  const handleClear = () => {
    setTextContent("");
    setTextValidationError(null);
    imageFiles.forEach((img) => URL.revokeObjectURL(img.preview));
    setImageFiles([]);
    if (imageInputRef.current) imageInputRef.current.value = "";
    fileFiles.forEach((f) => URL.revokeObjectURL(f.preview));
    setFileFiles([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const hasContent =
    Boolean(textContent.trim()) ||
    imageFiles.length > 0 ||
    fileFiles.length > 0;

  return (
    <>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">
        {submitError && (
          <div className="text-sm p-2 border border-maroon rounded bg-maroon/10 text-maroon">
            {submitError}
          </div>
        )}

        <div className="space-y-2">
          <label
            htmlFor="content-text"
            className="text-sm font-medium text-foreground"
          >
            Text Content (Markdown supported)
          </label>
          <Textarea
            id="content-text"
            placeholder="Write markdown here (for example: ## Heading, **bold**, - list)"
            value={textContent}
            onChange={(e) => {
              setTextContent(e.target.value);
              if (textValidationError) setTextValidationError(null);
            }}
            className="min-h-[100px] resize-none"
          />
          {textValidationError && (
            <p className="text-sm text-maroon">{textValidationError}</p>
          )}

          <Button
            type="button"
            onClick={handlePasteText}
            variant="secondary"
            className="cursor-pointer w-full"
          >
            <Clipboard />
            Paste Text from Clipboard
          </Button>
        </div>

        {allowFiles && (
          <>
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">
                  Or
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">
                Image Content
              </label>

              {imageFiles.length > 0 ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                    {imageFiles.map((imageFile) => (
                      <div
                        key={imageFile.id}
                        className="relative border border-border rounded-md p-2 bg-card group"
                      >
                        <Button
                          type="button"
                          onClick={() => handleRemoveImage(imageFile.id)}
                          variant="destructive"
                          size="icon"
                          className="absolute top-1 right-1 p-1 rounded-full cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                          aria-label="Remove image"
                        >
                          <X className="h-3 w-3" />
                        </Button>
                        <img
                          src={imageFile.preview}
                          alt="Preview"
                          className="w-full h-20 object-cover rounded"
                        />
                        <p className="text-xs text-muted-foreground truncate mt-1">
                          {imageFile.file.name}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {imageFiles.length} image
                    {imageFiles.length !== 1 ? "s" : ""} selected
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    onClick={handlePasteImage}
                    variant="secondary"
                    className="h-auto py-3 flex-col cursor-pointer flex items-center justify-center"
                  >
                    <Clipboard />
                    Paste Image
                  </Button>
                  <Button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    variant="secondary"
                    className="h-auto py-3 flex-col cursor-pointer flex items-center justify-center"
                  >
                    <Upload />
                    Upload Images
                  </Button>
                </div>
              )}

              <Input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                multiple
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">
                File Content
              </label>
              {fileFiles.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                  {fileFiles.map((fileItem) => (
                    <div
                      key={fileItem.id}
                      className="relative border border-border rounded-md p-2 bg-card group"
                    >
                      <Button
                        type="button"
                        onClick={() => handleRemoveFile(fileItem.id)}
                        variant="destructive"
                        size="icon"
                        className="absolute top-1 right-1 p-1 rounded-full cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                        aria-label="Remove file"
                      >
                        <X className="h-3 w-3" />
                      </Button>
                      <FileIcon className="h-4 w-4 text-muted-foreground" />
                      <p className="text-xs text-muted-foreground truncate mt-1">
                        {fileItem.file.name}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    variant="secondary"
                    className="h-auto py-3 flex-col cursor-pointer flex items-center justify-center"
                  >
                    <Upload />
                    Upload Files
                  </Button>
                  <Input
                    ref={fileInputRef}
                    type="file"
                    accept="*/*"
                    multiple
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <DrawerFooter className="flex-row">
        <Button
          type="button"
          onClick={handleSubmit}
          className="flex-1 cursor-pointer"
        >
          <Plus />
          Add Content
        </Button>

        <Button
          type="button"
          onClick={hasContent ? handleClear : onClose}
          variant={hasContent ? "destructive" : "outline"}
          className="cursor-pointer"
        >
          {hasContent ? "Clear" : "Close"}
        </Button>
      </DrawerFooter>

      <AlertDialog
        open={showEmptyContentDialog}
        onOpenChange={setShowEmptyContentDialog}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Empty Content</AlertDialogTitle>
            <AlertDialogDescription>
              Please add some content before submitting.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setShowEmptyContentDialog(false);
                onSubmit?.([]);
              }}
            >
              Go back to Box
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => setShowEmptyContentDialog(false)}>
              Add Content
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export { InsertContentComponent };
