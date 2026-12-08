import { spawn } from "node:child_process";
import { currentSignal } from "./run-signal.util";

export interface CommandOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
}

/** Output goes through process.stdout and process.stderr, so the transcript captures it. Resolves to the exit code. */
export function runCommand(
  command: string,
  args: string[],
  { cwd, env = process.env }: CommandOptions,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], signal: currentSignal() });

    child.stdout.on("data", (chunk: Buffer) => process.stdout.write(chunk));
    child.stderr.on("data", (chunk: Buffer) => process.stderr.write(chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
}
