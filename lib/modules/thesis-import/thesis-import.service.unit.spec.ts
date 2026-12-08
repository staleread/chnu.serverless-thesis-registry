import { describe, expect, it } from "vitest";
import type { Logger, LogFields } from "@infrastructure/logger/json.logger";
import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";
import type { IdempotencyContext, IdempotencyService } from "@services/idempotency/idempotency.service";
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

const context: IdempotencyContext = { bucket: "test-bucket", key: "incoming/batch.json", idemKey: "idem-key" };

function thesis(id: string): ThesisRecord {
  return { id, title: "Title", author: "Author", supervisor: "Supervisor", abstract: "Abstract", updatedAt: 1 };
}

interface Scenario {
  content?: string;
  staleIds?: string[];
  readError?: Error;
  saveError?: Error;
}

function setup({
  content = JSON.stringify([thesis("a"), thesis("b")]),
  staleIds = [],
  readError,
  saveError,
}: Scenario = {}) {
  const calls = {
    guarded: [] as S3ObjectRef[],
    reads: [] as S3ObjectRef[],
    saves: [] as ThesisRecord[],
    staleCounts: [] as number[],
    infos: [] as [string, LogFields | undefined][],
    warnings: [] as string[],
  };

  const logger: Logger = {
    info: (msg, fields) => void calls.infos.push([msg, fields]),
    warn: (msg) => void calls.warnings.push(msg),
    error: () => {},
  };

  // Always runs the work: claiming and marking are covered by the IdempotencyService spec.
  const idempotency = {
    async withIdempotency(ref: S3ObjectRef, work: (context: IdempotencyContext) => Promise<void>) {
      calls.guarded.push(ref);
      await work(context);
    },
  } as unknown as IdempotencyService;

  const service = new ThesisImportService(
    idempotency,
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
  it("imports inside the idempotency guard and saves every record", async () => {
    const { service, calls } = setup();

    await service.importFileOnce(object);

    expect(calls.guarded).toStrictEqual([object]);
    expect(calls.reads).toStrictEqual([object]);
    expect(calls.saves).toStrictEqual([thesis("a"), thesis("b")]);
    expect(calls.staleCounts).toStrictEqual([0]);
  });

  it("logs the result with the idempotency context", async () => {
    const { service, calls } = setup();

    await service.importFileOnce(object);

    expect(calls.infos).toStrictEqual([
      ["processed", { ...context, size: 100, accepted: 2, rejectedStale: 0, invalid: 0 }],
    ]);
  });

  it("counts records rejected as stale", async () => {
    const content = JSON.stringify([thesis("a"), thesis("b"), thesis("c")]);
    const { service, calls } = setup({ content, staleIds: ["a", "c"] });

    await service.importFileOnce(object);

    expect(calls.staleCounts).toStrictEqual([2]);
  });

  it("skips invalid records and saves the valid ones", async () => {
    const content = JSON.stringify([thesis("a"), { id: "broken" }, thesis("b")]);
    const { service, calls } = setup({ content });

    await service.importFileOnce(object);

    expect(calls.saves).toStrictEqual([thesis("a"), thesis("b")]);
    expect(calls.warnings).toStrictEqual(["invalid records skipped"]);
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
    });
  }

  for (const failure of ["readError", "saveError"] as const) {
    it(`propagates ${failure} to the idempotency guard`, async () => {
      const error = new Error("boom");
      const { service, calls } = setup({ [failure]: error });

      await expect(service.importFileOnce(object)).rejects.toBe(error);

      expect(calls.staleCounts).toStrictEqual([]);
    });
  }
});
