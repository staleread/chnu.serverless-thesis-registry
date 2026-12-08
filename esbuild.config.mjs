import { build } from "esbuild";

const options = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["@aws-sdk/*"],
};

await Promise.all([
  build({ ...options, entryPoints: ["handlers/thesis-import.ts"], outfile: "dist/index.mjs" }),
  build({
    ...options,
    entryPoints: ["experiments/non-atomic-counter/handler.ts"],
    outfile: "dist/non-atomic-counter/index.mjs",
  }),
]);
