import type { LogEvent } from "@infrastructure/observability/lambda-log.parser";

let sequence = 0;

export function createLogEvent(overrides: Partial<LogEvent> = {}): LogEvent {
  sequence++;

  return {
    timestamp: 1_796_105_334_641,
    logStreamName: "2026/12/01/lab4-master-registry[$LATEST]stream",
    message: `START RequestId: request-${sequence}\n`,
    eventId: `event-${sequence}`,
    ...overrides,
  };
}

/** A line in the Lambda JSON log format. */
export function createAppLogEvent(
  requestId: string,
  body: Record<string, unknown>,
  overrides: Partial<LogEvent> = {},
): LogEvent {
  return createLogEvent({
    message: `${JSON.stringify({ timestamp: "2026-12-01T06:08:54.641Z", level: "INFO", requestId, message: body })}\n`,
    ...overrides,
  });
}

/** A Lambda platform record, which carries the request ID under `record`. */
export function createPlatformLogEvent(requestId: string, overrides: Partial<LogEvent> = {}): LogEvent {
  return createLogEvent({
    message: JSON.stringify({ time: "2026-12-01T06:08:54.700Z", type: "platform.report", record: { requestId } }),
    ...overrides,
  });
}
