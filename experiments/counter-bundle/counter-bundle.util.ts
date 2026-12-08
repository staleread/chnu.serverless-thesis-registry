import { createHash } from "node:crypto";
import { chmod, copyFile, mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { LambdaFunction } from "@infrastructure/compute/lambda-function.resource";
import type { Logger } from "@infrastructure/logger/json.logger";

/** Atomic is the production bundle, non-atomic the experiment bundle with the lossy rejection counter. */
export const COUNTER_MODES = ["atomic", "non-atomic"] as const;

export type CounterMode = (typeof COUNTER_MODES)[number];

export interface CommandOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
}

/** What the runner provides: output, child processes, quiet AWS calls, interruption and failure. */
export interface CounterBundleRuntime {
  logger: Logger;
  root: string;
  bundles: Record<CounterMode, string>;
  runCommand(command: string, args: string[], options: CommandOptions): Promise<number>;
  quietly<T>(work: () => Promise<T>): Promise<T>;
  signal(): AbortSignal | undefined;
  fail(message: string): never;
  printError(text: string): void;
}

export interface DeployedCode {
  codeSha: string;
  table: string;
}

const ZIP_ENTRY = "index.mjs";
const ZIP_TIMESTAMP = new Date("1980-01-01T00:00:00Z");
const UPDATE_WAIT_SECONDS = 300;

/** The CodeSha256 Lambda reports: base64 of the SHA-256 of the zip file. */
export function codeSha256(zip: Uint8Array): string {
  return createHash("sha256").update(zip).digest("base64");
}

export function counterModeOf(codeSha: string, bundleShas: Record<CounterMode, string>): CounterMode | "unknown" {
  return COUNTER_MODES.find((mode) => bundleShas[mode] === codeSha) ?? "unknown";
}

/**
 * Fixed mtime, mode and timezone, and no extra attributes (`zip -X`): rebuilding the same code gives the same
 * CodeSha256 as the deployed one.
 */
export async function zipDeterministically(
  runtime: CounterBundleRuntime,
  source: string,
  stagingDir: string,
  zipPath: string,
): Promise<void> {
  const { fail } = runtime;
  const entry = join(stagingDir, ZIP_ENTRY);

  await mkdir(stagingDir, { recursive: true });
  await copyFile(source, entry);
  await chmod(entry, 0o644);
  await utimes(entry, ZIP_TIMESTAMP, ZIP_TIMESTAMP);
  await rm(zipPath, { force: true });

  const exitCode = await runtime
    .runCommand("zip", ["-q", "-X", zipPath, ZIP_ENTRY], {
      cwd: stagingDir,
      env: { ...process.env, TZ: "UTC" },
    })
    .catch((error: unknown) => fail(`zip is required (${(error as Error).message})`));

  if (exitCode !== 0) fail(`zip failed with exit code ${exitCode}`);
}

export async function fileCodeSha(path: string): Promise<string> {
  return codeSha256(await readFile(path));
}

export class CounterBundles {
  private readonly shas = new Map<CounterMode, string>();

  constructor(
    private readonly lambdaFunction: LambdaFunction,
    private readonly runDir: string,
    private readonly runtime: CounterBundleRuntime,
  ) {}

  zipOf(mode: CounterMode): string {
    return join(this.runDir, `${mode}.zip`);
  }

  async build(): Promise<void> {
    const { logger, fail } = this.runtime;

    logger.info("$ pnpm build");

    const exitCode = await this.runtime.runCommand("pnpm", ["--silent", "build"], { cwd: this.runtime.root });

    if (exitCode !== 0) fail("build failed");

    for (const mode of COUNTER_MODES) {
      await zipDeterministically(
        this.runtime,
        this.runtime.bundles[mode],
        join(this.runDir, `bundle-${mode}`),
        this.zipOf(mode),
      );
      this.shas.set(mode, await fileCodeSha(this.zipOf(mode)));
      logger.info(`${mode} bundle: ${this.zipOf(mode)} CodeSha256=${this.shas.get(mode)}`);
    }
  }

  modeOf(codeSha: string): CounterMode | "unknown" {
    const shas = Object.fromEntries(this.shas) as Record<CounterMode, string>;

    return counterModeOf(codeSha, shas);
  }

  describe(codeSha: string): void {
    this.runtime.logger.info(`deployed CodeSha256=${codeSha} => counter mode: ${this.modeOf(codeSha)}`);
  }

  async readCode(): Promise<DeployedCode> {
    const configuration = await this.runtime.quietly(() => this.lambdaFunction.configuration());

    if (configuration.LastUpdateStatus === "InProgress") {
      this.runtime.fail(`an update of ${this.lambdaFunction.name} is still in progress; try again later`);
    }

    return {
      codeSha: configuration.CodeSha256 ?? "",
      table: configuration.Environment?.Variables?.TABLE_NAME ?? "",
    };
  }

  /** The presigned download URL is never logged. */
  async saveDeployedCode(file: string): Promise<void> {
    const { logger, fail } = this.runtime;
    const { Code } = await this.runtime.quietly(() => this.lambdaFunction.details());
    const { codeSha } = await this.readCode();
    const response = await fetch(Code?.Location ?? fail("get-function returned no code location"), {
      signal: this.runtime.signal(),
    }).catch(() => fail("cannot download the deployed code"));

    if (!response.ok) fail(`cannot download the deployed code (HTTP ${response.status})`);

    await writeFile(file, new Uint8Array(await response.arrayBuffer()), { mode: 0o600 });

    if ((await fileCodeSha(file)) !== codeSha) fail("downloaded code does not match the deployed CodeSha256");

    logger.info(`saved the deployed code to ${file}`);
  }

  async deployZip(zip: string): Promise<DeployedCode> {
    const bytes = await readFile(zip);
    const expected = codeSha256(bytes);

    await this.lambdaFunction.updateCode(bytes);
    await this.waitUntilUpdated();

    const deployed = await this.readCode();

    if (deployed.codeSha !== expected) this.runtime.fail(`deployed CodeSha256 differs from ${zip}`);

    this.describe(deployed.codeSha);

    return deployed;
  }

  async waitUntilUpdated(): Promise<void> {
    this.runtime.logger.info(
      `$ Lambda.waitUntilFunctionUpdated ${JSON.stringify({ FunctionName: this.lambdaFunction.name })}`,
    );
    await this.runtime.quietly(() => this.lambdaFunction.waitUntilUpdated(UPDATE_WAIT_SECONDS, this.runtime.signal()));
  }

  /** Like `awsq lambda wait ... || log`: a failed wait is reported and the caller carries on. */
  async waitQuietlyUntilUpdated(): Promise<boolean> {
    try {
      await this.runtime.quietly(() =>
        this.lambdaFunction.waitUntilUpdated(UPDATE_WAIT_SECONDS, this.runtime.signal()),
      );
      return true;
    } catch (error) {
      this.runtime.printError(`${(error as Error).name}: ${(error as Error).message}`);
      return false;
    }
  }
}
