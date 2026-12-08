import { setTimeout as sleep } from "node:timers/promises";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { createNonAtomicCounterFixture } from "@tests/factory/non-atomic-counter.factory";
import { NonAtomicStaleRejectionCounter, selectStaleRejectionCounter } from "./non-atomic-counter.experiment";
import { DynamoDbStaleRejectionCounter } from "./stale-rejection.counter";

const enabled = { EXPERIMENT_NON_ATOMIC_COUNTER: "true" };

describe(selectStaleRejectionCounter, () => {
  it('should select the non-atomic variant when the flag is exactly "true"', () => {
    const { client, logger } = createNonAtomicCounterFixture();

    const counter = selectStaleRejectionCounter(enabled, client, "table", logger);

    expect(counter).toBeInstanceOf(NonAtomicStaleRejectionCounter);
  });

  it.each([undefined, "", "false", "TRUE", "1", " true"])(
    "should keep the atomic counter when the flag is %j",
    (value) => {
      const { client, logger } = createNonAtomicCounterFixture();

      const counter = selectStaleRejectionCounter({ EXPERIMENT_NON_ATOMIC_COUNTER: value }, client, "table", logger);

      expect(counter).toBeInstanceOf(DynamoDbStaleRejectionCounter);
    },
  );

  it("should wait NON_ATOMIC_DELAY_MS between the read and the write", async () => {
    const { client, logger, commands } = createNonAtomicCounterFixture();
    const counter = selectStaleRejectionCounter({ ...enabled, NON_ATOMIC_DELAY_MS: "100" }, client, "table", logger);

    const pending = counter.increment(1);
    await sleep(30);

    expect(commands).toHaveLength(1);

    await pending;

    expect(commands).toHaveLength(2);
  });

  it.each(["-1", "1.5", "abc"])("should reject NON_ATOMIC_DELAY_MS %j", (value) => {
    const { client, logger } = createNonAtomicCounterFixture();

    expect(() =>
      selectStaleRejectionCounter({ ...enabled, NON_ATOMIC_DELAY_MS: value }, client, "table", logger),
    ).toThrow(/NON_ATOMIC_DELAY_MS/);
  });
});

describe(NonAtomicStaleRejectionCounter.prototype.increment, () => {
  it("should read the counter with a consistent read", async () => {
    const { counter, commands } = createNonAtomicCounterFixture({ item: { rejectedCount: 5 } });

    await counter.increment(3);

    expect(commands[0]).toBeInstanceOf(GetCommand);
    expect((commands[0] as GetCommand).input).toStrictEqual({
      TableName: "table",
      Key: { PK: "STAT#rejected_updates" },
      ConsistentRead: true,
    });
  });

  it.each([
    { stored: "the stored value", item: { rejectedCount: 5 }, expected: 8 },
    { stored: "zero when the item is missing", item: undefined, expected: 3 },
  ])("should write the sum onto $stored with a plain write", async ({ item, expected }) => {
    const { counter, commands } = createNonAtomicCounterFixture({ item });

    await counter.increment(3);

    expect(commands[1]).toBeInstanceOf(UpdateCommand);
    expect((commands[1] as UpdateCommand).input).toStrictEqual({
      TableName: "table",
      Key: { PK: "STAT#rejected_updates" },
      UpdateExpression: "SET rejectedCount = :value, updatedAt = :now",
      ExpressionAttributeValues: { ":value": expected, ":now": 1000 },
    });
  });

  it("should warn that the experiment is active", async () => {
    const { counter, logger } = createNonAtomicCounterFixture();

    await counter.increment(3);

    expect(logger.messages("warn")).toStrictEqual(["EXPERIMENT: non-atomic rejection counter is active"]);
  });

  it("should do nothing when there are no rejections", async () => {
    const { counter, commands, logger } = createNonAtomicCounterFixture();

    await counter.increment(0);

    expect(commands).toStrictEqual([]);
    expect(logger.messages("warn")).toStrictEqual([]);
  });

  it("should propagate a read failure without writing", async () => {
    const error = new Error("AccessDeniedException");
    const { counter, commands } = createNonAtomicCounterFixture({ readError: error });

    await expect(counter.increment(1)).rejects.toBe(error);

    expect(commands).toHaveLength(1);
  });
});
