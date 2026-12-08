import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Resolve @infrastructure/*, @modules/*, @services/*, @config/* from tsconfig.json "paths".
    tsconfigPaths: true,
  },
  test: {
    include: ["lib/**/*.unit.spec.ts", "handlers/**/*.unit.spec.ts", "scripts/**/*.unit.spec.ts"],
  },
});
