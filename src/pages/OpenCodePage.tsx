import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { HomeIcon, ArrowRightIcon, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { resolvePairingCode } from "@/lib/api";

function formatInputCode(raw: string): string {
  const clean = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  if (clean.length > 3) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

export default function OpenCodePage() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rawCode = code.replace(/[^A-Z0-9]/gi, "");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (rawCode.length !== 6) {
      setError("Enter a 6-character pairing code (for example: K7M-9P2).");
      return;
    }

    setLoading(true);
    try {
      const result = await resolvePairingCode({
        code: rawCode,
      });
      navigate(`/${result.boxId}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Pairing code is invalid or expired.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-rows-[2.5rem_1fr] min-h-screen p-8 sm:p-20 gap-12 font-[family-name:var(--font-geist-mono)]">
      <div className="flex flex-row items-center gap-2">
        <Button variant="outline" size="icon" asChild>
          <Link to="/" aria-label="Home">
            <HomeIcon className="w-4 h-4" />
          </Link>
        </Button>
        <h2 className="text-2xl">/open</h2>
      </div>

      <div className="flex flex-col items-center justify-center max-w-md w-full mx-auto gap-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-bold">Open Box with Pairing Code</h1>
          <p className="text-sm text-muted-foreground">
            Generate a temporary 6-character code from any open box to jump to
            it on this device.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="w-full space-y-4">
          {error && (
            <div
              role="alert"
              className="text-sm p-2.5 border border-maroon rounded bg-maroon/10 text-maroon"
            >
              {error}
            </div>
          )}

          <input
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(formatInputCode(e.target.value))}
            placeholder="K7M-9P2"
            aria-label="6-character pairing code"
            disabled={loading}
            autoFocus
            className="w-full text-center text-3xl tracking-widest uppercase py-3 px-4 rounded-lg border-2 border-primary bg-card text-foreground placeholder:text-muted-foreground/40 outline-none focus:ring-2 focus:ring-ring"
          />

          <Button
            type="submit"
            disabled={loading || rawCode.length !== 6}
            className="w-full cursor-pointer"
            size="lg"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                Open Box
                <ArrowRightIcon className="w-4 h-4 ml-1" />
              </>
            )}
          </Button>
        </form>
      </div>
    </div>
  );
}
