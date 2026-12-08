import { join } from "node:path";
import { log, logError } from "./output.util";
import { repoPaths } from "../input/repo-paths.util";
import { RunExit, RunFailure } from "./run-failure.util";
import { acquireRunLock, type RunLock } from "./run-lock.util";
import { withAbortSignal } from "./run-signal.util";
import { RunTranscript } from "./run-transcript.util";

export interface RunContext {
  readonly name: string;
  readonly id: string;
  readonly dir: string;
  readonly transcriptPath: string;
}

export type RunBody = (run: RunContext) => Promise<void>;

/** Returns false when the cleanup failed; the run then exits with code 1. */
export type RunCleanup = () => Promise<boolean>;

const SIGNAL_EXIT_CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const;

type HandledSignal = keyof typeof SIGNAL_EXIT_CODES;

export function exitCodeOf(error: unknown): number {
  return error instanceof RunExit ? error.exitCode : 1;
}

export function failureMessageOf(error: unknown): string | undefined {
  if (error instanceof RunExit) return undefined;
  if (error instanceof RunFailure) return error.message;
  if (error instanceof Error) return `${error.name}: ${error.message}`;

  return String(error);
}

/** For argument checks before the run starts: no transcript, no lock. */
export async function parseOrExit<T>(parse: () => T | Promise<T>): Promise<T> {
  try {
    return await parse();
  } catch (error) {
    const message = failureMessageOf(error);

    if (message) logError(message);

    return process.exit(exitCodeOf(error));
  }
}

/**
 * Runs one script with a transcript under scripts/.out and the run lock. On every exit, including Ctrl-C,
 * SIGTERM and SIGHUP, it runs the cleanup once with further signals ignored, then exits.
 */
export async function runScript(name: string, body: RunBody, cleanup?: RunCleanup): Promise<never> {
  const transcript = RunTranscript.start(repoPaths.runOutput, name);
  const controller = new AbortController();
  let interruptCode: number | undefined;
  let cleaningUp = false;
  let lock: RunLock | undefined;
  let exitCode = 0;

  const onSignal = (signal: HandledSignal): void => {
    if (cleaningUp || interruptCode !== undefined) return;
    interruptCode = SIGNAL_EXIT_CODES[signal];
    controller.abort(new RunExit(interruptCode));
  };

  for (const signal of Object.keys(SIGNAL_EXIT_CODES) as HandledSignal[]) process.on(signal, onSignal);

  try {
    lock = acquireRunLock(join(repoPaths.runOutput, ".lock"));
    log(`run ${name} ${transcript.id}; output directory: ${transcript.dir}`);
    await withAbortSignal(controller.signal, () =>
      body({ name, id: transcript.id, dir: transcript.dir, transcriptPath: transcript.path }),
    );
  } catch (error) {
    exitCode = exitCodeOf(error);

    const message = interruptCode === undefined ? failureMessageOf(error) : undefined;

    if (message) logError(message);
  }

  cleaningUp = true;
  exitCode = interruptCode ?? exitCode;

  if (cleanup && !(await cleanupSucceeded(cleanup))) exitCode = 1;

  log(`finished with exit code ${exitCode}; transcript: ${transcript.path}`);
  lock?.release();
  transcript.stop();

  return process.exit(exitCode);
}

async function cleanupSucceeded(cleanup: RunCleanup): Promise<boolean> {
  try {
    return await cleanup();
  } catch (error) {
    logError(failureMessageOf(error) ?? "cleanup failed");
    return false;
  }
}
