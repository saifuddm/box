import { useState, useEffect } from "react";
import { useNavigate } from "react-router";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import type { CheckedState } from "@radix-ui/react-checkbox";
import { Label } from "@/components/ui/label";
import { Loader2Icon } from "lucide-react";
import { deriveAuthKey } from "@/lib/crypto";
import { getAppConfig, unlockBox, type AppConfig } from "@/lib/api";
import { TurnstileWidget } from "./TurnstileWidget";

interface PasswordDialogProps {
  boxId: string;
  boxName: string;
  passSalt: string;
  onUnlocked: () => void;
}

export default function PasswordDialog({
  boxId,
  boxName,
  passSalt,
  onUnlocked,
}: PasswordDialogProps) {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [rememberPassword, setRememberPassword] = useState<CheckedState>(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  useEffect(() => {
    getAppConfig()
      .then(setConfig)
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    if (config?.turnstileRequired && !turnstileToken) {
      setErrorMessage("Please complete the human verification check.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const authKey = await deriveAuthKey(password, passSalt);
      await unlockBox({
        boxId,
        authKey,
        remember: rememberPassword === true,
        turnstileToken,
      });
      onUnlocked();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Authentication failed. Please try again.",
      );
      setTurnstileReset((n) => n + 1);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AlertDialog open={true}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Unlock /{boxName}</AlertDialogTitle>
          <AlertDialogDescription>
            This box is password protected. Enter the password to access its
            content.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div className="text-sm p-2 border border-maroon rounded bg-maroon/10 text-maroon">
              {errorMessage}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              disabled={isSubmitting}
              autoFocus
            />
          </div>

          <div className="flex items-center space-x-2">
            <Checkbox
              id="remember"
              checked={rememberPassword}
              onCheckedChange={setRememberPassword}
            />
            <Label htmlFor="remember">Remember password for 24 hours</Label>
          </div>

          {config && (
            <TurnstileWidget
              siteKey={config.turnstileSiteKey}
              required={config.turnstileRequired}
              onToken={setTurnstileToken}
              resetSignal={turnstileReset}
            />
          )}

          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate("/")}
              disabled={isSubmitting}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!password || isSubmitting}
              className="cursor-pointer"
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <Loader2Icon className="w-4 h-4 animate-spin" />
                  Unlocking...
                </span>
              ) : (
                "Access Box"
              )}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
