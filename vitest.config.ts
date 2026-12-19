import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["fake-indexeddb/auto"],
    include: ["tests/**/*.test.ts"],
    testTimeout: 15000,
    clearMocks: true,
    restoreMocks: true,
  },
});
