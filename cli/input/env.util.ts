import { fail } from "../run/run-failure.util";

export function readIntegerEnv(env: NodeJS.ProcessEnv, name: string, fallback: number, minimum = 0): number {
  const raw = env[name];

  if (raw === undefined || raw === "") return fallback;

  const value = Number(raw);

  if (!/^\d+$/.test(raw) || value < minimum) {
    fail(`${name} must be a ${minimum > 0 ? "positive" : "non-negative"} integer`);
  }

  return value;
}
