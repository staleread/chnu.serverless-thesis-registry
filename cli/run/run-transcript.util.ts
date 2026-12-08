import { closeSync, existsSync, mkdirSync, openSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { LineRedactor } from "./redaction.util";

type Write = typeof process.stdout.write;

const MAX_RANDOM_SUFFIX = 32768;

export function createRunId(now: Date, random: number): string {
  const stamp = now
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replaceAll(/[-:]/g, "");

  return `${stamp}-${random}`;
}

export class RunTranscript {
  private readonly fd: number;
  private readonly restores: (() => void)[] = [];

  private constructor(
    readonly id: string,
    readonly dir: string,
    readonly path: string,
  ) {
    this.fd = openSync(path, "a");
  }

  /** Every later write to stdout and stderr, child process output included, is redacted and copied here without colors. */
  static start(outDir: string, name: string): RunTranscript {
    const id = createRunId(new Date(), Math.floor(Math.random() * MAX_RANDOM_SUFFIX));
    const dir = join(outDir, `${name}-${id}`);

    mkdirSync(dir, { recursive: true });

    const ignoreFile = join(outDir, ".gitignore");

    if (!existsSync(ignoreFile)) writeFileSync(ignoreFile, "*\n");

    const transcript = new RunTranscript(id, dir, join(dir, "transcript.log"));

    transcript.capture(process.stdout);
    transcript.capture(process.stderr);

    return transcript;
  }

  stop(): void {
    for (const restore of this.restores.splice(0)) restore();
    closeSync(this.fd);
  }

  private capture(stream: NodeJS.WriteStream): void {
    const original: Write = stream.write.bind(stream);
    const redactor = new LineRedactor();
    const forward = (text: string): void => {
      if (!text) return;
      original(text);
      writeSync(this.fd, stripVTControlCharacters(text));
    };

    stream.write = ((chunk: string | Uint8Array, ...rest: unknown[]): boolean => {
      const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      const callback = rest.find((argument) => typeof argument === "function") as (() => void) | undefined;

      forward(redactor.push(text));
      callback?.();

      return true;
    }) as Write;

    this.restores.push(() => {
      forward(redactor.flush());
      stream.write = original;
    });
  }
}
