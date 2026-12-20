import { lazy, Suspense, useEffect, type ComponentType } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "@/components/ThemeProvider";
import { SfxProvider } from "@/components/motion/SfxProvider";
import { Toaster } from "@/components/ui/sonner";
import { SiteHeader } from "@/components/SiteHeader";
import { CommandProvider } from "@/components/command/CommandProvider";

/** Shown when a page's code can't be downloaded, such as after a deploy or on a dropped connection. */
function PageLoadError() {
  return (
    <div className="mx-auto max-w-[1120px] px-4 sm:px-7">
      <SiteHeader />
      <div className="mx-auto mt-12 grid max-w-[520px] gap-4">
        <h1 className="m-0 text-[28px] leading-9 font-[650]">
          This page didn't load
        </h1>
        <p className="m-0 text-sub">
          Check your connection, then reload to try again.
        </p>
        <button
          type="button"
          className="btn pri justify-self-start"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    </div>
  );
}

// Each page is its own chunk, so a box link doesn't download the home page and vice versa.
const page = (load: () => Promise<{ default: ComponentType }>) =>
  lazy(() => load().catch(() => ({ default: PageLoadError })));
const HomePage = page(() => import("@/pages/HomePage"));
const OpenCodePage = page(() => import("@/pages/OpenCodePage"));
const DemoPage = page(() => import("@/pages/DemoPage"));
const AboutPage = page(() => import("@/pages/AboutPage"));
const WhyPage = page(() => import("@/pages/WhyPage"));
const SharePage = page(() => import("@/pages/SharePage"));
const BoxPage = page(() => import("@/pages/BoxPage"));

/** A new page starts at the top. Back and Forward keep the browser's scroll position. */
function ScrollToTop() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  useEffect(() => {
    if (navigationType !== "POP") window.scrollTo(0, 0);
  }, [pathname, navigationType]);
  return null;
}

export default function App() {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <SfxProvider>
          <BrowserRouter>
            <CommandProvider>
              <ScrollToTop />
              <main>
                <Suspense fallback={null}>
                  <Routes>
                    <Route path="/" element={<HomePage />} />
                    <Route
                      path="/create"
                      element={
                        <Navigate to="/" replace state={{ options: true }} />
                      }
                    />
                    <Route path="/open" element={<OpenCodePage />} />
                    <Route path="/demo" element={<DemoPage />} />
                    <Route path="/about" element={<AboutPage />} />
                    <Route path="/why" element={<WhyPage />} />
                    <Route path="/share" element={<SharePage />} />
                    <Route path="/:id" element={<BoxPage />} />
                  </Routes>
                </Suspense>
              </main>
              <Toaster />
            </CommandProvider>
          </BrowserRouter>
        </SfxProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
