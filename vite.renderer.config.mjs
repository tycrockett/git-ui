import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config
export default defineConfig({
  plugins: [react()],
  // Pin a fixed dev-server port for a second isolated instance, so it never
  // falls back off an in-use port (the fallback races the renderer load). Unset normally.
  server: process.env.BOLT_VITE_PORT
    ? { port: Number(process.env.BOLT_VITE_PORT), strictPort: true }
    : undefined,
  optimizeDeps: {
    include: ["monaco-editor", "@excalidraw/excalidraw"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          monaco: ["monaco-editor"],
          excalidraw: ["@excalidraw/excalidraw"],
        },
      },
    },
  },
});
