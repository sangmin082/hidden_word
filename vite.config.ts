import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base so the build also works inside a Capacitor web view.
export default defineConfig({ base: "./", plugins: [react()] });
