import { setTimeout as delay } from "node:timers/promises";
import { RunExit } from "./run-failure.util";
import { raceAbort, sleep, withAbortSignal } from "./run-signal.util";

describe(raceAbort, () => {
  it("should pass the result through outside an abortable scope", async () => {
    await expect(raceAbort(Promise.resolve(1))).resolves.toBe(1);
  });

  it("should reject with the abort reason as soon as the run is interrupted", async () => {
    const controller = new AbortController();
    const pending = withAbortSignal(controller.signal, () => raceAbort(delay(10_000)));

    controller.abort(new RunExit(130));

    await expect(pending).rejects.toStrictEqual(new RunExit(130));
  });

  it("should refuse to start after the run was interrupted", async () => {
    const controller = new AbortController();

    controller.abort(new RunExit(143));

    await expect(withAbortSignal(controller.signal, () => raceAbort(Promise.resolve(1)))).rejects.toBeInstanceOf(
      RunExit,
    );
  });
});

describe(sleep, () => {
  it("should stop sleeping when the run is interrupted", async () => {
    const controller = new AbortController();
    const pending = withAbortSignal(controller.signal, () => sleep(60));

    controller.abort(new RunExit(129));

    await expect(pending).rejects.toBeInstanceOf(RunExit);
  });
});
