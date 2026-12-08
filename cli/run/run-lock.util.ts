import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { fail } from "./run-failure.util";

export type ProcessProbe = (pid: number) => boolean;

export interface RunLock {
  release(): void;
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** A lock file is stale unless it names another process that still runs; an empty file is the old flock lock. */
export function isLockHeld(content: string, isAlive: ProcessProbe, ownPid = process.pid): boolean {
  const pid = Number(content.trim());

  return Number.isInteger(pid) && pid > 0 && pid !== ownPid && isAlive(pid);
}

/** Node has no flock: the lock is a file holding the owner's PID, taken over once that process is gone. */
export function acquireRunLock(path: string, isAlive: ProcessProbe = isProcessAlive): RunLock {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx");

      writeSync(fd, `${process.pid}\n`);
      closeSync(fd);

      return { release: () => releaseRunLock(path) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }

    if (isLockHeld(readLock(path), isAlive)) break;

    removeLock(path);
  }

  return fail(`another experiment script is running (lock: ${path})`);
}

function releaseRunLock(path: string): void {
  if (readLock(path).trim() === String(process.pid)) removeLock(path);
}

function removeLock(path: string): void {
  try {
    unlinkSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

function readLock(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}
