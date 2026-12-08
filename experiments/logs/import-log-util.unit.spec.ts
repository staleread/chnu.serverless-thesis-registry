import { createAppLogEvent, createLogEvent } from "@tests/factory/log-event.factory";
import {
  concurrencyStats,
  countMessages,
  hasMessage,
  isOutcome,
  keyProgress,
  newOutcomes,
  NON_ATOMIC_WARNING,
} from "./import-log.util";

describe(isOutcome, () => {
  it.each(["processed", "duplicate, skipped", "processing failed", "invalid input file, nothing processed"])(
    "should treat %s as an outcome",
    (msg) => {
      expect(isOutcome(createAppLogEvent("r1", { msg }))).toBe(true);
    },
  );

  it("should not treat other messages as outcomes", () => {
    expect(isOutcome(createAppLogEvent("r1", { msg: "s3 event received" }))).toBe(false);
  });
});

describe(countMessages, () => {
  it("should count the lines with both the key and the message", () => {
    const events = [
      createAppLogEvent("r1", { msg: "processing failed", key: "k" }),
      createAppLogEvent("r2", { msg: "processing failed", key: "k" }),
      createAppLogEvent("r3", { msg: "processing failed", key: "other" }),
      createAppLogEvent("r4", { msg: "processed", key: "k" }),
    ];

    expect(countMessages(events, "k", "processing failed")).toBe(2);
  });
});

describe(hasMessage, () => {
  it.each([
    { fields: { key: "seed", accepted: 5 }, expected: true },
    { fields: { key: "seed", accepted: 4 }, expected: false },
  ])("should match the message with fields $fields: $expected", ({ fields, expected }) => {
    const events = [createAppLogEvent("r1", { msg: "processed", key: "seed", accepted: 5 })];

    expect(hasMessage(events, "processed", fields)).toBe(expected);
  });
});

describe(keyProgress, () => {
  it.each([
    { msg: "processed", pending: 0 },
    { msg: "invalid input file, nothing processed", pending: 0 },
    { msg: "duplicate, skipped", pending: 1 },
  ])("should count a key whose last outcome is '$msg' as $pending pending", ({ msg, pending }) => {
    expect(keyProgress([createAppLogEvent("r1", { msg, key: "k" })], ["k"]).pending).toBe(pending);
  });

  it("should report a key that is waiting for a retry", () => {
    const events = [createAppLogEvent("r1", { msg: "processing failed", key: "k" })];

    expect(keyProgress(events, ["k"])).toStrictEqual({
      pending: 1,
      failedKeys: [],
      retrying: [{ key: "k", failed: 1 }],
    });
  });

  it("should report a key as failed after every attempt failed", () => {
    const events = ["r1", "r2", "r3"].map((id) => createAppLogEvent(id, { msg: "processing failed", key: "k" }));

    expect(keyProgress(events, ["k"])).toStrictEqual({ pending: 0, failedKeys: ["k"], retrying: [] });
  });
});

describe(newOutcomes, () => {
  it("should keep unseen outcome lines of the given idempotency keys", () => {
    const fresh = createAppLogEvent("r1", { msg: "duplicate, skipped", idemKey: "b/k#e" });
    const seen = createAppLogEvent("r2", { msg: "processed", idemKey: "b/k#e" });
    const otherKey = createAppLogEvent("r3", { msg: "processed", idemKey: "b/other#e" });
    const notOutcome = createAppLogEvent("r4", { msg: "s3 event received", idemKey: "b/k#e" });

    expect(newOutcomes([fresh, seen, otherKey, notOutcome], ["b/k#e"], new Set([seen.eventId]))).toStrictEqual([fresh]);
  });
});

describe(concurrencyStats, () => {
  it("should summarise the lines of a concurrent run", () => {
    const events = [
      createAppLogEvent("r1", { msg: "processed", rejectedStale: 5 }),
      createAppLogEvent("r2", { msg: "processed", rejectedStale: 3 }),
      createAppLogEvent("r2", { msg: NON_ATOMIC_WARNING }),
      createAppLogEvent("r3", { msg: "processing failed", reason: "AccessDeniedException" }),
      createLogEvent({ message: "User is not authorized to perform: dynamodb:GetItem on AccessDenied" }),
    ];

    expect(concurrencyStats(events)).toStrictEqual({
      processed: 2,
      rejectedStaleLogged: 8,
      failedAttempts: 1,
      nonAtomicWarnings: 1,
      accessDenied: 2,
      getItemDenied: 1,
    });
  });

  it("should count no stale rejections without processed lines", () => {
    expect(concurrencyStats([]).rejectedStaleLogged).toBe(0);
  });
});
