export type LogFields = Record<string, unknown>;

export interface Logger {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
}

export class JsonLogger implements Logger {
  info(msg: string, fields: LogFields = {}): void {
    console.info({ msg, ...fields });
  }

  warn(msg: string, fields: LogFields = {}): void {
    console.warn({ msg, ...fields });
  }

  error(msg: string, fields: LogFields = {}): void {
    console.error({ msg, ...fields });
  }
}
