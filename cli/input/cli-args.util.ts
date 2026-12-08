import { resolve } from "node:path";
import { fail } from "../run/run-failure.util";

/** pnpm runs scripts from the package root; a path typed by the user is relative to where pnpm was started. */
export function resolveUserPath(path: string, env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env.INIT_CWD ?? process.cwd(), path);
}

export function expectNoArguments(args: string[], usage: string): void {
  if (args.length > 0) fail(`usage: ${usage}`);
}

export function parseChoice<T extends string>(args: string[], choices: readonly T[], usage: string): T {
  const [choice] = args;

  if (args.length !== 1 || !choices.includes(choice as T)) fail(`usage: ${usage}`);

  return choice as T;
}

const TIME_ZONE_SUFFIX = /(Z|[+-]\d{2}:?\d{2})$/i;

/** ISO 8601; a time without a zone is UTC, as with `date -u -d`. */
export function parseUtcTime(text: string, label: string): number {
  const zoned = text.includes("T") && !TIME_ZONE_SUFFIX.test(text) ? `${text}Z` : text;
  const millis = Date.parse(zoned);

  if (Number.isNaN(millis)) fail(`cannot parse ${label}`);

  return Math.floor(millis / 1000);
}

export interface SaveEventOptions {
  help: boolean;
  upload: boolean;
  keyFilter: string;
  minutes: number;
  output?: string;
}

export function parseSaveEventArgs(args: string[]): SaveEventOptions {
  const options: SaveEventOptions = { help: false, upload: false, keyFilter: "", minutes: 60 };
  let minutes = "60";

  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    const value = (): string => args[++index] || fail(`${arg} needs a value`);

    if (arg === "--upload") options.upload = true;
    else if (arg === "--key") options.keyFilter = value();
    else if (arg === "--minutes") minutes = value();
    else if (arg === "-h" || arg === "--help") return { ...options, help: true };
    else if (arg.startsWith("-")) fail(`unknown option ${arg}`);
    else options.output = arg;
  }

  if (!/^\d+$/.test(minutes)) fail("--minutes must be a number");

  return { ...options, minutes: Number(minutes) };
}
