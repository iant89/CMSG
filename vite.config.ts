import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages serves this repository at /CMSG/, so built asset URLs need that prefix.
export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? "/CMSG/" : "/",
  plugins: [react()],
  build: { outDir: "dist", sourcemap: false }
});
