import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Policy ARNs are remembered here, because they cannot be discovered once detached. */
export class PolicyArnsState {
  private readonly path: string;

  constructor(private readonly outDir: string) {
    this.path = join(outDir, "cleanup-policy-arns.txt");
  }

  async load(): Promise<string[]> {
    try {
      return (await readFile(this.path, "utf8")).split("\n").filter((line) => line.trim() !== "");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async save(arns: string[]): Promise<void> {
    await mkdir(this.outDir, { recursive: true });
    // The flag "wx" never overwrites an existing .gitignore.
    await writeFile(join(this.outDir, ".gitignore"), "*\n", { flag: "wx" }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    await writeFile(this.path, arns.map((arn) => `${arn}\n`).join(""));
  }

  async clear(): Promise<void> {
    await rm(this.path, { force: true });
  }
}
