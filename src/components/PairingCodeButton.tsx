import { useState } from "react";
import { KeyRoundIcon, CopyIcon, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./ui/alert-dialog";
import { createPairingCode } from "@/lib/api";

interface PairingCodeButtonProps {
  boxId: string;
}

function formatCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)}-${code.slice(3)}` : code;
}

export function PairingCodeButton({ boxId }: PairingCodeButtonProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [minutesLeft, setMinutesLeft] = useState(10);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = async (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) return;

    if (code && expiresAt && expiresAt - Date.now() > 30_000) {
      setMinutesLeft(Math.max(1, Math.ceil((expiresAt - Date.now()) / 60_000)));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await createPairingCode(boxId);
      setCode(result.code);
      setExpiresAt(result.expiresAt);
      setMinutesLeft(
        Math.max(1, Math.ceil((result.expiresAt - Date.now()) / 60_000)),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not generate pairing code",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(formatCode(code));
      toast("Pairing code copied");
    } catch {
      toast.error("Could not copy code");
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger asChild>
        <Button
          variant="outline"
          size="lg"
          className="cursor-pointer"
          aria-label="Show pairing code for another device"
          title="Open on another device with a 6-character code"
        >
          <KeyRoundIcon />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Open on Another Device</AlertDialogTitle>
          <AlertDialogDescription>
            Go to <strong>/open</strong> on your other device and enter this
            temporary code. It expires in about {minutesLeft} minute
            {minutesLeft === 1 ? "" : "s"}.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="text-sm p-2 border border-destructive rounded bg-destructive/10 text-destructive">
            {error}
          </div>
        ) : code ? (
          <div className="flex flex-col items-center gap-3 py-4">
            <div className="text-3xl font-bold tracking-widest font-mono bg-muted px-6 py-3 rounded-lg border border-border select-all">
              {formatCode(code)}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="cursor-pointer"
              onClick={handleCopy}
            >
              <CopyIcon className="w-4 h-4 mr-1" />
              Copy Code
            </Button>
          </div>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogAction>Done</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
