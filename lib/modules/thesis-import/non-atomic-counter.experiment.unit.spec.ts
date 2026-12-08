import { describe, expect, it } from "vitest";
import { setTimeout as sleep } from "node:timers/promises";
import { GetCommand, UpdateCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { Logger } from "@infrastructure/logger/json.logger";
import { NonAtomicStaleRejectionCounter, selectStaleRejectionCounter } from "./non-atomic-counter.experiment";
import { DynamoDbStaleRejectionCounter } from "./stale-rejection.counter";

function setup({ item, readError }: { item?: Record<string, unknown>; readError?: Error } = {}) {
  const commands: unknown[] = [];
  const warnings: string[] = [];

  const client = {
    async send(command: unknown) {
      commands.push(command);
      if (!(command instanceof GetCommand)) return {};
      if (readError) throw readError;
      return { Item: item };
    },
  } as unknown as DynamoDBDocumentClient;

  const logger: Logger = {
    info: () => {},
    warn: (msg) => void warnings.push(msg),
    error: () => {},
  };

  const counter = new NonAtomicStaleRejectionCounter(client, "table", logger, () => 1000);

  return { client, logger, counter, commands, warnings };
}

describe("selectStaleRejectionCounter", () => {
  it('selects the non-atomic variant when the flag is exactly "true"', () => {
    const { client, logger } = setup();

    const counter = selectStaleRejectionCounter({ EXPERIMENT_NON_ATOMIC_COUNTER: "true" }, client, "table", logger);

    expect(counter).toBeInstanceOf(NonAtomicStaleRejectionCounter);
  });

  for (const value of [undefined, "", "false", "TRUE", "1", " true"]) {
    it(`keeps the atomic counter when the flag is ${JSON.stringify(value) ?? "unset"}`, () => {
      const { client, logger } = setup();

      const counter = selectStaleRejectionCounter({ EXPERIMENT_NON_ATOMIC_COUNTER: value }, client, "table", logger);

      expect(counter).toBeInstanceOf(DynamoDbStaleRejectionCounter);
    });
  }
});

describe("NON_ATOMIC_DELAY_MS", () => {
  const enabled = { EXPERIMENT_NON_ATOMIC_COUNTER: "true" };

  it("waits between the read and the write", async () => {
    const { client, logger, commands } = setup();
    const counter = selectStaleRejectionCounter({ ...enabled, NON_ATOMIC_DELAY_MS: "100" }, client, "table", logger);

    const pending = counter.increment(1);
    await sleep(30);
    expect(commands.length).toBe(1);

    await pending;
    expect(commands.length).toBe(2);
  });

  for (const value of ["-1", "1.5", "abc"]) {
    it(`rejects ${JSON.stringify(value)}`, () => {
      const { client, logger } = setup();

      expect(() =>
        selectStaleRejectionCounter({ ...enabled, NON_ATOMIC_DELAY_MS: value }, client, "table", logger),
      ).toThrow(/NON_ATOMIC_DELAY_MS/);
    });
  }
});

describe("NonAtomicStaleRejectionCounter.increment", () => {
  for (const [name, item, expected] of [
    ["adds to the stored value", { rejectedCount: 5 }, 8],
    ["starts from zero when the item is missing", undefined, 3],
  ] as const) {
    it(`${name} with a consistent read followed by a plain write`, async () => {
      const { counter, commands, warnings } = setup({ item });

      await counter.increment(3);

      const [read, write] = commands;
      expect(commands.length).toBe(2);
      expect(read).toBeInstanceOf(GetCommand);
      expect((read as GetCommand).input).toStrictEqual({
        TableName: "table",
        Key: { PK: "STAT#rejected_updates" },
        ConsistentRead: true,
      });
      expect(write).toBeInstanceOf(UpdateCommand);
      expect((write as UpdateCommand).input).toStrictEqual({
        TableName: "table",
        Key: { PK: "STAT#rejected_updates" },
        UpdateExpression: "SET rejectedCount = :value, updatedAt = :now",
        ExpressionAttributeValues: { ":value": expected, ":now": 1000 },
      });
      expect(warnings).toStrictEqual(["EXPERIMENT: non-atomic rejection counter is active"]);
    });
  }

  it("does nothing when there are no rejections", async () => {
    const { counter, commands, warnings } = setup();

    await counter.increment(0);

    expect(commands).toStrictEqual([]);
    expect(warnings).toStrictEqual([]);
  });

  it("propagates a read failure without writing", async () => {
    const error = new Error("AccessDeniedException");
    const { counter, commands } = setup({ readError: error });

    await expect(counter.increment(1)).rejects.toBe(error);

    expect(commands.length).toBe(1);
  });
});
