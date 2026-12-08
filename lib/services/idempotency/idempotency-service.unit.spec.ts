import { createIdempotencyFixture } from "@tests/factory/idempotency.factory";
import { createS3ObjectRef } from "@tests/factory/s3-object.factory";
import { type IdempotencyContext, IdempotencyService } from "./idempotency.service";

const object = createS3ObjectRef();
const idemKey = "test-bucket/incoming/batch.json#etag-1";

describe(IdempotencyService.prototype.withIdempotency, () => {
  it("should claim the object, run the work with the log context and mark it COMPLETED", async () => {
    const { service, calls } = createIdempotencyFixture();
    const contexts: IdempotencyContext[] = [];

    await service.withIdempotency(object, async (context) => void contexts.push(context));

    expect(calls.claims).toStrictEqual([idemKey]);
    expect(contexts).toStrictEqual([{ bucket: "test-bucket", key: "incoming/batch.json", idemKey }]);
    expect(calls.statuses).toStrictEqual([[idemKey, "COMPLETED"]]);
  });

  it("should skip the work for a duplicate event", async () => {
    const { service, calls, logger } = createIdempotencyFixture({ claimed: false });
    let ran = false;

    await service.withIdempotency(object, async () => void (ran = true));

    expect(ran).toBe(false);
    expect(calls.statuses).toStrictEqual([]);
    expect(logger.messages("info")).toStrictEqual(["duplicate, skipped"]);
  });

  it("should mark the event FAILED and rethrow when the work fails", async () => {
    const error = new Error("boom");
    const { service, calls } = createIdempotencyFixture();

    await expect(service.withIdempotency(object, () => Promise.reject(error))).rejects.toBe(error);

    expect(calls.statuses).toStrictEqual([[idemKey, "FAILED"]]);
  });

  it("should rethrow the original error when marking FAILED also fails", async () => {
    const error = new Error("work failed");
    const { service, calls, logger } = createIdempotencyFixture({ markError: new Error("mark failed") });

    await expect(service.withIdempotency(object, () => Promise.reject(error))).rejects.toBe(error);

    expect(calls.statuses).toStrictEqual([[idemKey, "FAILED"]]);
    expect(logger.messages("warn")).toStrictEqual(["could not mark event as FAILED"]);
  });
});
