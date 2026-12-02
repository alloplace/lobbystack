import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL("../../", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@lobbystack/shared": `${root}/packages/shared/src/index.ts`,
    },
  },
  test: { include: ["src/**/*.test.ts"] },
});
