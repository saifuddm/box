import { BrowserRouter, Route, Routes } from "react-router";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Toaster } from "@/components/ui/sonner";
import HomePage from "@/pages/HomePage";
import CreatePage from "@/pages/CreatePage";
import OpenCodePage from "@/pages/OpenCodePage";
import DemoPage from "@/pages/DemoPage";
import AboutPage from "@/pages/AboutPage";
import WhyPage from "@/pages/WhyPage";
import BoxPage from "@/pages/BoxPage";

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <main>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/create" element={<CreatePage />} />
            <Route path="/open" element={<OpenCodePage />} />
            <Route path="/demo" element={<DemoPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/why" element={<WhyPage />} />
            <Route path="/:id" element={<BoxPage />} />
          </Routes>
        </main>
        <Toaster />
      </BrowserRouter>
    </ThemeProvider>
  );
}
