import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

// The service worker keeps the app shell on the device, so Box opens instantly from the home screen and offline.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
    // Opened from the home screen, save every page and feature now, so all of Box works offline later.
    // A browser tab keeps downloading only the pages it visits.
    if (window.matchMedia("(display-mode: standalone)").matches) {
      navigator.serviceWorker.ready.then((sw) =>
        sw.active?.postMessage("precache"),
      );
    }
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
