import { createAppLogEvent, createLogEvent, createPlatformLogEvent } from "@tests/factory/log-event.factory";
import {
  correlateLogs,
  formatLogLine,
  jqText,
  linesOfRequests,
  logBody,
  requestIdOf,
  toLogEvents,
} from "./lambda-log.parser";

describe(toLogEvents, () => {
  it("should sort the events by timestamp", () => {
    const events = toLogEvents([
      { timestamp: 3, message: "c" },
      { timestamp: 1, message: "a" },
    ]);

    expect(events.map(({ message }) => message)).toStrictEqual(["a", "c"]);
  });

  it("should fill missing fields with empty values", () => {
    expect(toLogEvents([{}])).toStrictEqual([{ timestamp: 0, logStreamName: "", message: "", eventId: "" }]);
  });
});

describe(logBody, () => {
  it.each([
    {
      format: "the JSON log format",
      event: createAppLogEvent("r1", { msg: "processed" }),
      expected: { msg: "processed" },
    },
    {
      format: "a top-level object",
      event: createLogEvent({ message: '{"msg":"processed","key":"k"}' }),
      expected: { msg: "processed", key: "k" },
    },
    { format: "plain text", event: createLogEvent({ message: "START RequestId: r1" }), expected: {} },
    { format: "a JSON array", event: createLogEvent({ message: "[1,2]" }), expected: {} },
  ])("should read the body of $format", ({ event, expected }) => {
    expect(logBody(event)).toStrictEqual(expected);
  });
});

describe(requestIdOf, () => {
  it.each([
    { kind: "an application line", event: createAppLogEvent("r1", { msg: "x" }), expected: "r1" },
    { kind: "a platform record", event: createPlatformLogEvent("r2"), expected: "r2" },
    { kind: "a text line", event: createLogEvent(), expected: "" },
  ])("should read the request ID of $kind", ({ event, expected }) => {
    expect(requestIdOf(event)).toBe(expected);
  });
});

describe(formatLogLine, () => {
  it("should print the second, the stream and the message without its trailing newline", () => {
    const event = createLogEvent({ timestamp: 1_796_105_334_641, logStreamName: "stream", message: "hello\n" });

    expect(formatLogLine(event)).toBe("2026-12-01T06:08:54Z stream hello");
  });
});

describe(jqText, () => {
  it.each([
    { value: "text", expected: "text" },
    { value: 3, expected: "3" },
    { value: null, expected: "null" },
    { value: undefined, expected: "null" },
  ])("should render $value like jq interpolation", ({ value, expected }) => {
    expect(jqText(value)).toBe(expected);
  });
});

describe(correlateLogs, () => {
  it("should keep the lines with the marker and every line of their requests", () => {
    const marked = createAppLogEvent("r1", { msg: "processed", key: "incoming/exp-c-1.json" });
    const sameRequest = createPlatformLogEvent("r1");
    const otherRequest = createAppLogEvent("r2", { msg: "processed", key: "incoming/other.json" });

    expect(correlateLogs([marked, sameRequest, otherRequest], "exp-c-")).toStrictEqual([marked, sameRequest]);
  });

  it("should not join text lines through an empty request ID", () => {
    const marked = createLogEvent({ message: "exp-c- in plain text" });
    const unrelated = createLogEvent({ message: "other plain text" });

    expect(correlateLogs([marked, unrelated], "exp-c-")).toStrictEqual([marked]);
  });
});

describe(linesOfRequests, () => {
  it("should keep every line of the requests of the given lines", () => {
    const outcome = createAppLogEvent("r1", { msg: "duplicate, skipped" });
    const report = createPlatformLogEvent("r1");
    const other = createPlatformLogEvent("r2");

    expect(linesOfRequests([outcome, report, other], [outcome])).toStrictEqual([outcome, report]);
  });
});
