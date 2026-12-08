import { styleText } from "node:util";
import type { LogFields, Logger } from "./json.logger";

type LevelColor = "yellow" | "red";

export class TextLogger implements Logger {
  info(msg: string, fields?: LogFields): void {
    console.log(this.format(process.stdout, msg, fields));
  }

  warn(msg: string, fields?: LogFields): void {
    console.warn(this.format(process.stderr, `WARN: ${msg}`, fields, "yellow"));
  }

  error(msg: string, fields?: LogFields): void {
    console.error(this.format(process.stderr, `ERROR: ${msg}`, fields, "red"));
  }

  /** Colors only when the stream is a terminal and NO_COLOR is unset. */
  private format(stream: NodeJS.WriteStream, msg: string, fields?: LogFields, color?: LevelColor): string {
    const time = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const suffix = fields && Object.keys(fields).length > 0 ? ` ${JSON.stringify(fields)}` : "";
    const line = `${msg}${suffix}`;

    return `${styleText("gray", `[${time}]`, { stream })} ${color ? styleText(color, line, { stream }) : line}`;
  }
}
