import { describe, expect, it } from "vitest";
import type { Logger } from "@infrastructure/logger/json.logger";
import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";
import type { FinalEventStatus } from "./idempotency.repository";
import { IdempotencyService, type IdempotencyContext } from "./idempotency.service";

const object: S3ObjectRef = {
  bucket: "test-bucket",
  key: "incoming/batch.json",
  eTag: "etag-1",
  versionId: null,
  size: 100,
  eventTime: null,
};

const idemKey = "test-bucket/incoming/batch.json#etag-1";

function setup({ claimed = true, markError }: { claimed?: boolean; markError?: Error } = {}) {
  const calls = {
    claims: [] as string[],
    statuses: [] as [string, FinalEventStatus][],
    work: [] as IdempotencyContext[],
    infos: [] as string[],
    warnings: [] as string[],
  };

  const logger: Logger = {
    info: (msg) => void calls.infos.push(msg),
    warn: (msg) => void calls.warnings.push(msg),
    error: () => {},
  };

  const service = new IdempotencyService(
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
    logger,
  );

  const work = async (context: IdempotencyContext) => void calls.work.push(context);

  return { service, calls, work };
}

describe("IdempotencyService.withIdempotency", () => {
  it("claims the object, runs the work with the log context and marks it COMPLETED", async () => {
    const { service, calls, work } = setup();

    await service.withIdempotency(object, work);

    expect(calls.claims).toStrictEqual([idemKey]);
    expect(calls.work).toStrictEqual([{ bucket: "test-bucket", key: "incoming/batch.json", idemKey }]);
    expect(calls.statuses).toStrictEqual([[idemKey, "COMPLETED"]]);
  });

  it("skips the work for a duplicate event", async () => {
    const { service, calls, work } = setup({ claimed: false });

    await service.withIdempotency(object, work);

    expect(calls.work).toStrictEqual([]);
    expect(calls.statuses).toStrictEqual([]);
    expect(calls.infos).toStrictEqual(["duplicate, skipped"]);
  });

  it("marks the event FAILED and rethrows when the work fails", async () => {
    const error = new Error("boom");
    const { service, calls } = setup();

    await expect(service.withIdempotency(object, () => Promise.reject(error))).rejects.toBe(error);

    expect(calls.statuses).toStrictEqual([[idemKey, "FAILED"]]);
  });

  it("rethrows the original error when marking FAILED also fails", async () => {
    const error = new Error("work failed");
    const { service, calls } = setup({ markError: new Error("mark failed") });

    await expect(service.withIdempotency(object, () => Promise.reject(error))).rejects.toBe(error);

    expect(calls.statuses).toStrictEqual([[idemKey, "FAILED"]]);
    expect(calls.warnings).toStrictEqual(["could not mark event as FAILED"]);
  });
});
