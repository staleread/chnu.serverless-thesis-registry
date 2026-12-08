import type { MetricAlarm } from "@aws-sdk/client-cloudwatch";
import { alarmLines, clockSkewSeconds, isoSeconds, metricsWindow } from "./lab-session.util";

describe(isoSeconds, () => {
  it("should format epoch seconds without milliseconds", () => {
    expect(isoSeconds(1_796_119_200)).toBe("2026-12-01T10:00:00Z");
  });
});

describe(metricsWindow, () => {
  it("should widen the range to whole minutes, ending after the last minute", () => {
    expect(metricsWindow(1_796_119_230, 1_796_119_250)).toStrictEqual({
      start: "2026-12-01T10:00:00Z",
      end: "2026-12-01T10:01:00Z",
    });
  });

  it("should add a minute even when the end is on a minute boundary", () => {
    expect(metricsWindow(1_796_119_200, 1_796_119_260).end).toBe("2026-12-01T10:02:00Z");
  });
});

describe(alarmLines, () => {
  it("should list name, state and state change time", () => {
    const alarms: MetricAlarm[] = [
      { AlarmName: "lab4-lambda-errors-alarm", StateValue: "OK", StateUpdatedTimestamp: new Date(1_796_119_200_000) },
    ];

    expect(alarmLines(alarms)).toStrictEqual(["  lab4-lambda-errors-alarm: OK (since 2026-12-01T10:00:00.000Z)"]);
  });
});

describe(clockSkewSeconds, () => {
  it("should return how far the local clock is ahead of the AWS Date header", () => {
    expect(clockSkewSeconds(1_796_119_211, "Tue, 01 Dec 2026 10:00:00 GMT")).toBe(11);
  });

  it.each([null, "not a date"])("should return undefined for the header %j", (header) => {
    expect(clockSkewSeconds(1_796_119_211, header)).toBeUndefined();
  });
});
