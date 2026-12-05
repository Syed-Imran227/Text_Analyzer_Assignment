import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

// Skip parent-directory package lookups that trigger sandbox EPERM outside the repo.
process.env.VITEST_SKIP_INSTALL_CHECKS ??= "1";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
