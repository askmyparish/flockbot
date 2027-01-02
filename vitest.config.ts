import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.mjs"],
    setupFiles: ["test/setup.ts"],
    allowOnly: false,
    // Reuse workers and imported dependencies; setup.ts resets network guards per file.
    isolate: false,
    // On Windows the failure log starts PowerShell to check each new folder's
    // ACL, which takes seconds on a busy runner. 30s outlasts that check's own
    // 15s limit, so a hung check still fails as itself rather than a timeout.
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
  },
});
