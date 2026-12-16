import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { HomeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import {
  addTextItem,
  createBox,
  getAppConfig,
  type AppConfig,
} from "@/lib/api";
import {
  deriveAuthKey,
  generateSaltHex,
  MIN_PASSWORD_LENGTH,
} from "@/lib/crypto";
import {
  buildPasswordContent,
  generateBoxName,
  generatePassword,
} from "@/lib/quick-box-names";

export default function CreatePage() {
  const navigate = useNavigate();
  const [boxName, setBoxName] = useState("");
  const [boxPassword, setBoxPassword] = useState("");
  const [loadingMode, setLoadingMode] = useState<
    "form" | "quick-public" | "quick-protected" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  useEffect(() => {
    getAppConfig()
      .then(setConfig)
      .catch(() => {});
  }, []);

  const isLoading = loadingMode !== null;

  const ensureTurnstile = (): boolean => {
    if (config?.turnstileRequired && !turnstileToken) {
      setError("Please complete the human verification check first.");
      return false;
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const trimmedName = boxName.trim();
    if (!trimmedName) {
      setError("Please enter a box name.");
      return;
    }

    if (boxPassword.length > 0 && boxPassword.length < MIN_PASSWORD_LENGTH) {
      setError(
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters (or leave it empty for a public box).`,
      );
      return;
    }

    if (!ensureTurnstile()) return;

    setLoadingMode("form");
    try {
      let passSalt: string | null = null;
      let authKey: string | null = null;

      if (boxPassword.length > 0) {
        passSalt = generateSaltHex();
        authKey = await deriveAuthKey(boxPassword, passSalt);
      }

      const created = await createBox({
        name: trimmedName,
        passSalt,
        authKey,
        turnstileToken,
      });

      navigate(`/${created.id}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to create box. Please try again.",
      );
      setTurnstileReset((n) => n + 1);
    } finally {
      setLoadingMode(null);
    }
  };

  const handleQuickCreate = async (passwordProtected: boolean) => {
    setError(null);
    if (!ensureTurnstile()) return;

    setLoadingMode(passwordProtected ? "quick-protected" : "quick-public");
    try {
      const generatedName = generateBoxName();
      let passSalt: string | null = null;
      let authKey: string | null = null;
      let generatedPassword: string | null = null;

      if (passwordProtected) {
        generatedPassword = generatePassword();
        passSalt = generateSaltHex();
        authKey = await deriveAuthKey(generatedPassword, passSalt);
      }

      const created = await createBox({
        name: generatedName,
        passSalt,
        authKey,
        turnstileToken,
      });

      if (generatedPassword) {
        await addTextItem(
          created.id,
          buildPasswordContent(generatedPassword),
        );
      }

      navigate(`/${created.id}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to create box. Please try again.",
      );
      setTurnstileReset((n) => n + 1);
    } finally {
      setLoadingMode(null);
    }
  };

  return (
    <div className="grid grid-rows-[2.5rem_1fr_auto] md:grid-cols-[1fr_0.25fr] items-center justify-items-center md:justify-items-start min-h-screen p-8 pb-20 gap-12 sm:p-20 font-[family-name:var(--font-geist-mono)]">
      <div className="flex flex-row items-center gap-2 self-start justify-self-start">
        <Button variant="outline" size="icon" asChild>
          <Link to="/" aria-label="Home">
            <HomeIcon className="w-4 h-4" />
          </Link>
        </Button>
        <h2 className="text-2xl">Create a new Box</h2>
      </div>
      <p className="text-sm hidden md:block text-muted-foreground">Limits</p>

      <form
        className="w-full flex flex-col gap-8 items-center sm:items-start"
        onSubmit={handleSubmit}
      >
        <div className="flex flex-col space-y-2 w-full max-w-md">
          {error && (
            <div
              role="alert"
              className="text-maroon text-sm mb-4 p-2.5 border border-maroon rounded bg-maroon/10"
            >
              {error}
            </div>
          )}

          <label htmlFor="boxName" className="text-foreground">
            Box Name
          </label>
          <input
            id="boxName"
            type="text"
            name="boxName"
            value={boxName}
            onChange={(e) => setBoxName(e.target.value)}
            placeholder="my-cool-box"
            maxLength={80}
            className="border-b-2 border-primary bg-transparent outline-none mb-6 py-1 text-foreground placeholder:text-muted-foreground placeholder:opacity-50"
            required
            disabled={isLoading}
          />

          <label htmlFor="boxPassword" className="text-foreground">
            Box Password (optional, min {MIN_PASSWORD_LENGTH} chars)
          </label>
          <input
            type="password"
            name="boxPassword"
            id="boxPassword"
            value={boxPassword}
            onChange={(e) => setBoxPassword(e.target.value)}
            placeholder="Leave empty for link-only access"
            className="border-b-2 border-primary bg-transparent outline-none py-1 text-foreground placeholder:text-muted-foreground placeholder:opacity-50"
            disabled={isLoading}
          />
          <p className="text-xs text-muted-foreground pt-1">
            Boxes are private by link and never publicly searchable. Password
            keys are stretched in your browser before leaving your device.
          </p>
        </div>

        {config && (
          <TurnstileWidget
            siteKey={config.turnstileSiteKey}
            required={config.turnstileRequired}
            onToken={setTurnstileToken}
            resetSignal={turnstileReset}
          />
        )}

        <div className="flex flex-col items-center gap-3 sm:flex-row flex-wrap">
          <Button type="submit" className="cursor-pointer" disabled={isLoading}>
            {loadingMode === "form" ? "Creating..." : "Create Box"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleQuickCreate(false)}
            disabled={isLoading}
            className="cursor-pointer"
          >
            {loadingMode === "quick-public" ? "Creating..." : "Quick Create"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleQuickCreate(true)}
            disabled={isLoading}
            className="cursor-pointer"
          >
            {loadingMode === "quick-protected"
              ? "Creating..."
              : "Quick Create Protected"}
          </Button>
        </div>
      </form>

      <div className="text-sm self-start text-muted-foreground space-y-1">
        <p className="md:hidden font-medium text-foreground">Limits</p>
        <p>TTL: 24 hours</p>
        <p>Files: up to 50 MB / box</p>
        <p>Items: up to 25 / box</p>
        <p>Notes: up to 64 KB</p>
      </div>
    </div>
  );
}
