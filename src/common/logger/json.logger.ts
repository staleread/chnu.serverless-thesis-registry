export type LogFields = Record<string, unknown>;

export interface Logger {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
}

export class JsonLogger implements Logger {
  info(msg: string, fields: LogFields = {}): void {
    console.info(JSON.stringify({ msg, ...fields }));
  }

  warn(msg: string, fields: LogFields = {}): void {
    console.warn(JSON.stringify({ msg, ...fields }));
  }

  error(msg: string, fields: LogFields = {}): void {
    console.error(JSON.stringify({ msg, ...fields }));
  }
}
