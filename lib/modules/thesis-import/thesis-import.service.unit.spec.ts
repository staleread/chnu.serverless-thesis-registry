import { createS3ObjectRef } from "@tests/factory/s3-object.factory";
import { createThesisImportFixture } from "@tests/factory/thesis-import.factory";
import { createThesisRecord } from "@tests/factory/thesis-record.factory";
import { ThesisImportService } from "./thesis-import.service";

const object = createS3ObjectRef();
const thesis = (id: string) => createThesisRecord({ id });

describe(ThesisImportService.prototype.importFileOnce, () => {
  it("should import inside the idempotency guard and save every record", async () => {
    const { service, calls } = createThesisImportFixture();

    await service.importFileOnce(object);

    expect(calls.guarded).toStrictEqual([object]);
    expect(calls.reads).toStrictEqual([object]);
    expect(calls.saves).toStrictEqual([thesis("a"), thesis("b")]);
    expect(calls.increments).toStrictEqual([0]);
  });

  it("should log the result with the idempotency context", async () => {
    const { service, logger, context } = createThesisImportFixture();

    await service.importFileOnce(object);

    expect(logger.entries).toStrictEqual([
      { level: "info", msg: "processed", fields: { ...context, size: 100, accepted: 2, rejectedStale: 0 } },
    ]);
  });

  it("should count records rejected as stale", async () => {
    const content = JSON.stringify([thesis("a"), thesis("b"), thesis("c")]);
    const { service, calls } = createThesisImportFixture({ content, staleIds: ["a", "c"] });

    await service.importFileOnce(object);

    expect(calls.increments).toStrictEqual([2]);
  });

  it("should skip invalid records and save the valid ones", async () => {
    const content = JSON.stringify([thesis("a"), { id: "broken" }, thesis("b")]);
    const { service, calls, logger } = createThesisImportFixture({ content });

    await service.importFileOnce(object);

    expect(calls.saves).toStrictEqual([thesis("a"), thesis("b")]);
    expect(logger.messages("warn")).toStrictEqual(["invalid records skipped"]);
  });

  it.each([
    { problem: "is not valid JSON", content: "{oops" },
    { problem: "is not an array", content: "{}" },
  ])('should complete without writes or a "processed" log when the file $problem', async ({ content }) => {
    const { service, calls, logger } = createThesisImportFixture({ content });

    await service.importFileOnce(object);

    expect(calls.saves).toStrictEqual([]);
    expect(calls.increments).toStrictEqual([]);
    expect(logger.messages("warn")).toStrictEqual(["invalid input file, nothing processed"]);
    expect(logger.messages("info")).toStrictEqual([]);
  });

  it.each(["readError", "saveError"] as const)("should propagate %s to the idempotency guard", async (failure) => {
    const error = new Error("boom");
    const { service, calls } = createThesisImportFixture({ [failure]: error });

    await expect(service.importFileOnce(object)).rejects.toBe(error);

    expect(calls.increments).toStrictEqual([]);
  });
});
