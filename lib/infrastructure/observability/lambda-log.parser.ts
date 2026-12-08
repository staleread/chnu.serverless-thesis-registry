import type { FilteredLogEvent } from "@aws-sdk/client-cloudwatch-logs";
import { isObject, parseJson } from "@infrastructure/json/json.util";

export interface LogEvent {
  timestamp: number;
  logStreamName: string;
  message: string;
  eventId: string;
}

export type LogBody = Record<string, unknown>;

export function toLogEvents(events: FilteredLogEvent[]): LogEvent[] {
  return events
    .map(({ timestamp = 0, logStreamName = "", message = "", eventId = "" }) => ({
      timestamp,
      logStreamName,
      message,
      eventId,
    }))
    .sort((a, b) => a.timestamp - b.timestamp);
}

/** jq's `a // b`: b when a is null, false or missing. */
function orElse(value: unknown, fallback: unknown): unknown {
  return value === undefined || value === null || value === false ? fallback : value;
}

/** Lambda JSON log format: {"timestamp","level","requestId","message":{msg,...}}; platform records: {"time","type","record":{"requestId",...}}. */
export function parsedLine(event: LogEvent): Record<string, unknown> {
  const parsed = parseJson(event.message);

  return isObject(parsed) ? parsed : {};
}

export function logBody(event: LogEvent): LogBody {
  const parsed = parsedLine(event);

  return isObject(parsed.message) ? parsed.message : parsed;
}

export function requestIdOf(event: LogEvent): string {
  const parsed = parsedLine(event);
  const record = isObject(parsed.record) ? parsed.record.requestId : undefined;

  return String(orElse(orElse(parsed.requestId, record), ""));
}

/** Renders a value the way jq string interpolation does. */
export function jqText(value: unknown): string {
  return typeof value === "string" ? value : (JSON.stringify(value) ?? "null");
}

export function logTime(event: LogEvent): string {
  return new Date(Math.floor(event.timestamp / 1000) * 1000).toISOString().replace(".000Z", "Z");
}

export function formatLogLine(event: LogEvent): string {
  return `${logTime(event)} ${event.logStreamName} ${event.message.replace(/\n$/, "")}`;
}

/** All lines containing the marker, plus every line of the same request IDs. */
export function correlateLogs(events: LogEvent[], marker: string): LogEvent[] {
  const ids = new Set(
    events
      .filter((event) => event.message.includes(marker))
      .map(requestIdOf)
      .filter((id) => id !== ""),
  );

  return events.filter((event) => event.message.includes(marker) || ids.has(requestIdOf(event)));
}

export function linesOfRequests(events: LogEvent[], lines: LogEvent[]): LogEvent[] {
  const ids = new Set(lines.map(requestIdOf));

  return events.filter((event) => ids.has(requestIdOf(event)));
}
