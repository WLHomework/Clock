import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri expects a fixed dev server port and rebuilds the shell itself.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1432,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
