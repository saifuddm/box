import { Link } from "react-router";
import { HeaderLink, SiteHeader } from "@/components/SiteHeader";
import { Button } from "@/components/ui/button";

export default function HomePage() {
  return (
    <div className="relative grid grid-rows-[20px_1fr_20px] items-center justify-items-center min-h-screen p-8 pb-20 gap-16 sm:p-20 overflow-hidden">
      {/* Animated Background Elements */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="box-bg box-bg-1">
          <img
            src="/box.svg"
            alt=""
            width={120}
            height={120}
            className="opacity-[0.08] grayscale"
          />
        </div>
        <div className="box-bg box-bg-2">
          <img
            src="/box.svg"
            alt=""
            width={80}
            height={80}
            className="opacity-[0.06] grayscale"
          />
        </div>
        <div className="box-bg box-bg-3">
          <img
            src="/box.svg"
            alt=""
            width={150}
            height={150}
            className="opacity-[0.10] grayscale"
          />
        </div>
        <div className="box-bg box-bg-4">
          <img
            src="/box.svg"
            alt=""
            width={100}
            height={100}
            className="opacity-[0.08] grayscale"
          />
        </div>
        <div className="box-bg box-bg-5">
          <img
            src="/box.svg"
            alt=""
            width={90}
            height={90}
            className="opacity-[0.07] grayscale"
          />
        </div>
        <div className="box-bg box-bg-6">
          <img
            src="/box.svg"
            alt=""
            width={110}
            height={110}
            className="opacity-[0.09] grayscale"
          />
        </div>
      </div>

      {/* Header */}
      <div className="relative z-10 w-full">
        <SiteHeader>
          <HeaderLink to="/about">About</HeaderLink>
          <HeaderLink to="/why">Why</HeaderLink>
          <HeaderLink to="/demo">Demo</HeaderLink>
        </SiteHeader>
      </div>

      {/* Main */}
      <main className="relative z-10 flex flex-col gap-8 row-start-2 items-center w-full">
        <div className="flex flex-col gap-2 text-center sm:text-left">
          <h1 className="text-4xl font-bold">Welcome to Box</h1>
          <h2 className="text-lg text-muted-foreground">
            Create short lived boxes to pass information between devices.
          </h2>
        </div>

        <div className="flex gap-4 items-center flex-col sm:flex-row w-full justify-center">
          <Button asChild variant="default">
            <Link to="/create">Create Box</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/open">Open with Code</Link>
          </Button>
        </div>

        <div className="flex flex-col gap-2 text-center sm:text-left">
          <p className="text-sm text-muted-foreground opacity-70">
            New to Box? Try the interactive{" "}
            <Link
              to="/demo"
              className="border border-border px-2 py-0.5 rounded-md hover:text-foreground transition-colors"
            >
              Demo
            </Link>{" "}
            sandbox. Boxes stay unlisted and expire automatically after 24
            hours.
          </p>
        </div>
      </main>

      <footer className="relative z-10 row-start-3 flex flex-wrap items-center justify-center gap-2">
        {/* The header hides its page links on phones, so they live here there. */}
        <nav
          aria-label="Pages"
          className="flex w-full justify-center gap-5 text-sm sm:hidden"
        >
          <Link
            to="/about"
            className="text-muted-foreground hover:text-foreground"
          >
            About
          </Link>
          <Link
            to="/why"
            className="text-muted-foreground hover:text-foreground"
          >
            Why
          </Link>
          <Link
            to="/demo"
            className="text-muted-foreground hover:text-foreground"
          >
            Demo
          </Link>
        </nav>
        <p className="text-muted-foreground">Made with ❤️ by</p>
        <Button asChild variant="outline">
          <a
            href="https://sunken-ships.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            SUNKen SHIP
          </a>
        </Button>
      </footer>
    </div>
  );
}
