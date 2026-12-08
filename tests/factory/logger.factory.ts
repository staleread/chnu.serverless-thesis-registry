import type { LogFields, Logger } from "@infrastructure/logger/json.logger";

export type LogLevel = keyof Logger;

export interface LogEntry {
  level: LogLevel;
  msg: string;
  fields?: LogFields;
}

export interface RecordingLogger extends Logger {
  readonly entries: LogEntry[];
  messages(level: LogLevel): string[];
}

export function createRecordingLogger(): RecordingLogger {
  const entries: LogEntry[] = [];
  const record =
    (level: LogLevel) =>
    (msg: string, fields?: LogFields): void =>
      void entries.push({ level, msg, ...(fields && { fields }) });

  return {
    entries,
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
    messages: (level) => entries.filter((entry) => entry.level === level).map(({ msg }) => msg),
  };
}
