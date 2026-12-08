import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunFailure } from "./run-failure.util";
import { acquireRunLock, isLockHeld } from "./run-lock.util";

const alive = (): boolean => true;
const dead = (): boolean => false;

describe(isLockHeld, () => {
  it.each([
    { content: "4242\n", isAlive: alive, expected: true, case: "a live process" },
    { content: "4242\n", isAlive: dead, expected: false, case: "a dead process" },
    { content: "", isAlive: alive, expected: false, case: "an empty flock-era file" },
    { content: "garbage", isAlive: alive, expected: false, case: "unreadable content" },
    { content: "1000", isAlive: alive, expected: false, case: "the own process" },
  ])("should treat a lock of $case as held: $expected", ({ content, isAlive, expected }) => {
    expect(isLockHeld(content, isAlive, 1000)).toBe(expected);
  });
});

describe(acquireRunLock, () => {
  let dir: string;
  let lockPath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "run-lock-"));
    lockPath = join(dir, ".lock");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("should write the own PID into a new lock file", () => {
    acquireRunLock(lockPath, alive);

    expect(readFileSync(lockPath, "utf8")).toBe(`${process.pid}\n`);
  });

  it("should refuse a lock held by another live process", () => {
    writeFileSync(lockPath, "4242\n");

    expect(() => acquireRunLock(lockPath, alive)).toThrow(RunFailure);
  });

  it("should take over a lock of a process that is gone", () => {
    writeFileSync(lockPath, "4242\n");

    acquireRunLock(lockPath, dead);

    expect(readFileSync(lockPath, "utf8")).toBe(`${process.pid}\n`);
  });

  it("should remove the lock file on release", () => {
    acquireRunLock(lockPath, alive).release();

    expect(existsSync(lockPath)).toBe(false);
  });
});
