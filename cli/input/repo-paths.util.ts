import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

export const repoPaths = {
  root,
  runOutput: join(root, "scripts", ".out"),
  productionBundle: join(root, "dist", "index.mjs"),
  experimentBundle: join(root, "dist", "non-atomic-counter", "index.mjs"),
  generateTestFiles: join(root, "scripts", "generate-test-files.ts"),
  tsx: join(root, "node_modules", ".bin", "tsx"),
};
