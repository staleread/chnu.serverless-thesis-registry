import { build } from "esbuild";

await build({
  entryPoints: ["handlers/thesis-import.ts"],
  outfile: "dist/index.mjs",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["@aws-sdk/*"],
});
