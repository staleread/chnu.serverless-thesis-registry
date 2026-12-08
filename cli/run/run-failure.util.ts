export class RunFailure extends Error {
  override readonly name = "RunFailure";
}

/** Ends the run with an exit code and no error message. */
export class RunExit extends Error {
  override readonly name = "RunExit";

  constructor(readonly exitCode: number) {
    super(`exit ${exitCode}`);
  }
}

export function fail(message: string): never {
  throw new RunFailure(message);
}

export function exitWith(exitCode: number): never {
  throw new RunExit(exitCode);
}
