import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "@/components/ThemeProvider";
import { SfxProvider } from "@/components/motion/SfxProvider";
import { Toaster } from "@/components/ui/sonner";

// Each page is its own chunk, so a box link doesn't download the home page and vice versa.
const HomePage = lazy(() => import("@/pages/HomePage"));
const OpenCodePage = lazy(() => import("@/pages/OpenCodePage"));
const DemoPage = lazy(() => import("@/pages/DemoPage"));
const AboutPage = lazy(() => import("@/pages/AboutPage"));
const WhyPage = lazy(() => import("@/pages/WhyPage"));
const BoxPage = lazy(() => import("@/pages/BoxPage"));

export default function App() {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <SfxProvider>
          <BrowserRouter>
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
                  <Route path="/:id" element={<BoxPage />} />
                </Routes>
              </Suspense>
            </main>
            <Toaster />
          </BrowserRouter>
        </SfxProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
