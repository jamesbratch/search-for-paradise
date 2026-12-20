import { defineConfig } from "vitest/config";

export default defineConfig({
  // The same "@/..." imports as tsconfig.json.
  resolve: { tsconfigPaths: true },
});
