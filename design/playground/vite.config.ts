import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Multi-page: the playground (index), the app it frames, and the earlier motion experiments.
export default defineConfig({
  plugins: [react()],
  server: { allowedHosts: true },
  build: {
    rollupOptions: {
      input: {
        index: "index.html",
        app: "app.html",
        "motion-lab": "motion-lab.html",
        playful: "playful.html",
        strip: "strip.html",
      },
    },
  },
});
