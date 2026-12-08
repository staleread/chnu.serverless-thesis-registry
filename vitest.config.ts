import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    include: [
      "lib/**/*.unit.spec.ts",
      "handlers/**/*.unit.spec.ts",
      "cli/**/*.unit.spec.ts",
      "scripts/**/*.unit.spec.ts",
      "experiments/**/*.unit.spec.ts",
    ],
  },
});
