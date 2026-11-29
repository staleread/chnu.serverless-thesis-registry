import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Logger } from "../common/logger/json.logger";
import type { FinalEventStatus } from "../idempotency/idempotency.repository";
import type { S3ObjectRef } from "../s3/s3-object.interface";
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

    assert.deepEqual(calls.claims, [idempotencyKey]);
    assert.deepEqual(calls.reads, [object]);
    assert.deepEqual(calls.saves, [thesis("a"), thesis("b")]);
    assert.deepEqual(calls.staleCounts, [0]);
    assert.deepEqual(calls.statuses, [[idempotencyKey, "COMPLETED"]]);
  });

  it("does nothing for a duplicate event", async () => {
    const { service, calls } = setup({ claimed: false });

    await service.importFileOnce(object);

    assert.deepEqual(calls.reads, []);
    assert.deepEqual(calls.saves, []);
    assert.deepEqual(calls.staleCounts, []);
    assert.deepEqual(calls.statuses, []);
  });

  it("counts records rejected as stale", async () => {
    const content = JSON.stringify([thesis("a"), thesis("b"), thesis("c")]);
    const { service, calls } = setup({ content, staleIds: ["a", "c"] });

    await service.importFileOnce(object);

    assert.deepEqual(calls.staleCounts, [2]);
    assert.deepEqual(calls.statuses, [[idempotencyKey, "COMPLETED"]]);
  });

  it("skips invalid records and saves the valid ones", async () => {
    const content = JSON.stringify([thesis("a"), { id: "broken" }, thesis("b")]);
    const { service, calls } = setup({ content });

    await service.importFileOnce(object);

    assert.deepEqual(calls.saves, [thesis("a"), thesis("b")]);
    assert.deepEqual(calls.warnings, ["invalid records skipped"]);
    assert.deepEqual(calls.statuses, [[idempotencyKey, "COMPLETED"]]);
  });

  for (const [name, content] of [
    ["is not valid JSON", "{oops"],
    ["is not an array", "{}"],
  ] as const) {
    it(`completes without writes when the file ${name}`, async () => {
      const { service, calls } = setup({ content });

      await service.importFileOnce(object);

      assert.deepEqual(calls.saves, []);
      assert.deepEqual(calls.staleCounts, []);
      assert.deepEqual(calls.warnings, ["invalid input file, nothing processed"]);
      assert.deepEqual(calls.statuses, [[idempotencyKey, "COMPLETED"]]);
    });
  }

  for (const failure of ["readError", "saveError"] as const) {
    it(`marks the event FAILED and rethrows on ${failure}`, async () => {
      const error = new Error("boom");
      const { service, calls } = setup({ [failure]: error });

      await assert.rejects(service.importFileOnce(object), (thrown) => thrown === error);

      assert.deepEqual(calls.staleCounts, []);
      assert.deepEqual(calls.statuses, [[idempotencyKey, "FAILED"]]);
    });
  }

  it("rethrows the original error when marking FAILED also fails", async () => {
    const error = new Error("read failed");
    const { service, calls } = setup({ readError: error, markError: new Error("mark failed") });

    await assert.rejects(service.importFileOnce(object), (thrown) => thrown === error);

    assert.deepEqual(calls.statuses, [[idempotencyKey, "FAILED"]]);
    assert.deepEqual(calls.warnings, ["could not mark event as FAILED"]);
  });
});
