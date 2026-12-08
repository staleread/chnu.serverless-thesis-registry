import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout } from "node:timers/promises";

const scope = new AsyncLocalStorage<AbortSignal>();

export function withAbortSignal<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  return scope.run(signal, work);
}

export function currentSignal(): AbortSignal | undefined {
  return scope.getStore();
}

export async function sleep(seconds: number): Promise<void> {
  const signal = currentSignal();

  try {
    await setTimeout(seconds * 1000, undefined, { signal });
  } catch (error) {
    throw signal?.aborted ? signal.reason : error;
  }
}

/** Rejects as soon as the run is interrupted; the work itself keeps running until the process exits. */
export function raceAbort<T>(work: Promise<T>): Promise<T> {
  const signal = currentSignal();

  if (!signal) return work;
  if (signal.aborted) return Promise.reject(signal.reason);

  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason);

    signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}
