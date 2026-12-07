import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Resolve @lib/*, @common/*, @config/* from tsconfig.json "paths".
    tsconfigPaths: true,
  },
  test: {
    include: ["lib/**/*.unit.spec.ts", "handlers/**/*.unit.spec.ts", "scripts/**/*.unit.spec.ts"],
  },
});
