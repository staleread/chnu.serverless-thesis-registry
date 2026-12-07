import type { LogFields, Logger } from "./json.logger";

/** Human-readable logger for scripts: "[2026-12-07T10:00:00Z] message {fields}". */
export class TextLogger implements Logger {
  info(msg: string, fields?: LogFields): void {
    console.log(this.format(msg, fields));
  }

  warn(msg: string, fields?: LogFields): void {
    console.warn(this.format(`WARN: ${msg}`, fields));
  }

  error(msg: string, fields?: LogFields): void {
    console.error(this.format(`ERROR: ${msg}`, fields));
  }

  private format(msg: string, fields?: LogFields): string {
    const time = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const suffix = fields && Object.keys(fields).length > 0 ? ` ${JSON.stringify(fields)}` : "";

    return `[${time}] ${msg}${suffix}`;
  }
}
