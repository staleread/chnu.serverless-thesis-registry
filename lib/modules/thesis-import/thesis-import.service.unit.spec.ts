import { describe, expect, it } from "vitest";
import type { Logger } from "@infrastructure/logger/json.logger";
import type { FinalEventStatus } from "@infrastructure/storage/dynamodb/idempotency.repository";
import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";
import type { ThesisRecord } from "./record.interface";
import { ThesisImportService } from "./thesis-import.service";

const object: S3ObjectRef = {
  bucket: "test-bucket",
  key: "incoming/batch.json",
  eTag: "etag-1",
  versionId: null,
  size: 100,
  eventTime: null,
};

const idempotencyKey = "test-bucket/incoming/batch.json#etag-1";

function thesis(id: string): ThesisRecord {
  return { id, title: "Title", author: "Author", supervisor: "Supervisor", abstract: "Abstract", updatedAt: 1 };
}

interface Scenario {
  content?: string;
  claimed?: boolean;
  staleIds?: string[];
  readError?: Error;
  saveError?: Error;
  markError?: Error;
}

function setup({
  content = JSON.stringify([thesis("a"), thesis("b")]),
  claimed = true,
  staleIds = [],
  readError,
  saveError,
  markError,
}: Scenario = {}) {
  const calls = {
    claims: [] as string[],
    statuses: [] as [string, FinalEventStatus][],
    reads: [] as S3ObjectRef[],
    saves: [] as ThesisRecord[],
    staleCounts: [] as number[],
    warnings: [] as string[],
  };

  const logger: Logger = {
    info: () => {},
    warn: (msg) => void calls.warnings.push(msg),
    error: () => {},
  };

  const service = new ThesisImportService(
    {
      async tryClaim(key) {
        calls.claims.push(key);
        return claimed;
      },
      async markFinished(key, status) {
        calls.statuses.push([key, status]);
        if (markError) throw markError;
      },
    },
    {
      async putIfNewer(record) {
        if (saveError) throw saveError;
        calls.saves.push(record);
        return !staleIds.includes(record.id);
      },
    },
    {
      async addStaleRejections(count) {
        calls.staleCounts.push(count);
      },
    },
    {
      async readText(ref) {
        calls.reads.push(ref);
        if (readError) throw readError;
        return content;
      },
    },
    logger,
  );

  return { service, calls };
}

describe("ThesisImportService.importFileOnce", () => {
  it("saves every record and marks the event COMPLETED", async () => {
    const { service, calls } = setup();

    await service.importFileOnce(object);

    expect(calls.claims).toStrictEqual([idempotencyKey]);
    expect(calls.reads).toStrictEqual([object]);
    expect(calls.saves).toStrictEqual([thesis("a"), thesis("b")]);
    expect(calls.staleCounts).toStrictEqual([0]);
    expect(calls.statuses).toStrictEqual([[idempotencyKey, "COMPLETED"]]);
  });

  it("does nothing for a duplicate event", async () => {
    const { service, calls } = setup({ claimed: false });

    await service.importFileOnce(object);

    expect(calls.reads).toStrictEqual([]);
    expect(calls.saves).toStrictEqual([]);
    expect(calls.staleCounts).toStrictEqual([]);
    expect(calls.statuses).toStrictEqual([]);
  });

  it("counts records rejected as stale", async () => {
    const content = JSON.stringify([thesis("a"), thesis("b"), thesis("c")]);
    const { service, calls } = setup({ content, staleIds: ["a", "c"] });

    await service.importFileOnce(object);

    expect(calls.staleCounts).toStrictEqual([2]);
    expect(calls.statuses).toStrictEqual([[idempotencyKey, "COMPLETED"]]);
  });

  it("skips invalid records and saves the valid ones", async () => {
    const content = JSON.stringify([thesis("a"), { id: "broken" }, thesis("b")]);
    const { service, calls } = setup({ content });

    await service.importFileOnce(object);

    expect(calls.saves).toStrictEqual([thesis("a"), thesis("b")]);
    expect(calls.warnings).toStrictEqual(["invalid records skipped"]);
    expect(calls.statuses).toStrictEqual([[idempotencyKey, "COMPLETED"]]);
  });

  for (const [name, content] of [
    ["is not valid JSON", "{oops"],
    ["is not an array", "{}"],
  ] as const) {
    it(`completes without writes when the file ${name}`, async () => {
      const { service, calls } = setup({ content });

      await service.importFileOnce(object);

      expect(calls.saves).toStrictEqual([]);
      expect(calls.staleCounts).toStrictEqual([]);
      expect(calls.warnings).toStrictEqual(["invalid input file, nothing processed"]);
      expect(calls.statuses).toStrictEqual([[idempotencyKey, "COMPLETED"]]);
    });
  }

  for (const failure of ["readError", "saveError"] as const) {
    it(`marks the event FAILED and rethrows on ${failure}`, async () => {
      const error = new Error("boom");
      const { service, calls } = setup({ [failure]: error });

      await expect(service.importFileOnce(object)).rejects.toBe(error);

      expect(calls.staleCounts).toStrictEqual([]);
      expect(calls.statuses).toStrictEqual([[idempotencyKey, "FAILED"]]);
    });
  }

  it("rethrows the original error when marking FAILED also fails", async () => {
    const error = new Error("read failed");
    const { service, calls } = setup({ readError: error, markError: new Error("mark failed") });

    await expect(service.importFileOnce(object)).rejects.toBe(error);

    expect(calls.statuses).toStrictEqual([[idempotencyKey, "FAILED"]]);
    expect(calls.warnings).toStrictEqual(["could not mark event as FAILED"]);
  });
});
