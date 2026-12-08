import { describe, expect, it } from "vitest";
import { setTimeout as sleep } from "node:timers/promises";
import { GetCommand, UpdateCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { Logger } from "@infrastructure/logger/json.logger";
import { NonAtomicStatisticsRepository, selectStatisticsRepository } from "./non-atomic-counter.experiment";
import { DynamoDbStatisticsRepository } from "./statistics.repository";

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

  const repository = new NonAtomicStatisticsRepository(client, "table", logger, () => 1000);

  return { client, logger, repository, commands, warnings };
}

describe("selectStatisticsRepository", () => {
  it('selects the non-atomic variant when the flag is exactly "true"', () => {
    const { client, logger } = setup();

    const repository = selectStatisticsRepository({ EXPERIMENT_NON_ATOMIC_COUNTER: "true" }, client, "table", logger);

    expect(repository).toBeInstanceOf(NonAtomicStatisticsRepository);
  });

  for (const value of [undefined, "", "false", "TRUE", "1", " true"]) {
    it(`keeps the atomic repository when the flag is ${JSON.stringify(value) ?? "unset"}`, () => {
      const { client, logger } = setup();

      const repository = selectStatisticsRepository({ EXPERIMENT_NON_ATOMIC_COUNTER: value }, client, "table", logger);

      expect(repository).toBeInstanceOf(DynamoDbStatisticsRepository);
    });
  }
});

describe("NON_ATOMIC_DELAY_MS", () => {
  const enabled = { EXPERIMENT_NON_ATOMIC_COUNTER: "true" };

  it("waits between the read and the write", async () => {
    const { client, logger, commands } = setup();
    const repository = selectStatisticsRepository({ ...enabled, NON_ATOMIC_DELAY_MS: "100" }, client, "table", logger);

    const pending = repository.addStaleRejections(1);
    await sleep(30);
    expect(commands.length).toBe(1);

    await pending;
    expect(commands.length).toBe(2);
  });

  for (const value of ["-1", "1.5", "abc"]) {
    it(`rejects ${JSON.stringify(value)}`, () => {
      const { client, logger } = setup();

      expect(() =>
        selectStatisticsRepository({ ...enabled, NON_ATOMIC_DELAY_MS: value }, client, "table", logger),
      ).toThrow(/NON_ATOMIC_DELAY_MS/);
    });
  }
});

describe("NonAtomicStatisticsRepository.addStaleRejections", () => {
  for (const [name, item, expected] of [
    ["adds to the stored value", { rejectedCount: 5 }, 8],
    ["starts from zero when the item is missing", undefined, 3],
  ] as const) {
    it(`${name} with a consistent read followed by a plain write`, async () => {
      const { repository, commands, warnings } = setup({ item });

      await repository.addStaleRejections(3);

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
    const { repository, commands, warnings } = setup();

    await repository.addStaleRejections(0);

    expect(commands).toStrictEqual([]);
    expect(warnings).toStrictEqual([]);
  });

  it("propagates a read failure without writing", async () => {
    const error = new Error("AccessDeniedException");
    const { repository, commands } = setup({ readError: error });

    await expect(repository.addStaleRejections(1)).rejects.toBe(error);

    expect(commands.length).toBe(1);
  });
});
