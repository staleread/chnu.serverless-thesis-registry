import { describe, expect, it } from "vitest";
import { createS3ObjectRef } from "@tests/factory/s3-object.factory";
import { createThesisImportFixture } from "@tests/factory/thesis-import.factory";
import { createThesisRecord } from "@tests/factory/thesis-record.factory";

const object = createS3ObjectRef();
const thesis = (id: string) => createThesisRecord({ id });

describe("ThesisImportService.importFileOnce", () => {
  it("imports inside the idempotency guard and saves every record", async () => {
    const { service, calls } = createThesisImportFixture();

    await service.importFileOnce(object);

    expect(calls.guarded).toStrictEqual([object]);
    expect(calls.reads).toStrictEqual([object]);
    expect(calls.saves).toStrictEqual([thesis("a"), thesis("b")]);
    expect(calls.increments).toStrictEqual([0]);
  });

  it("logs the result with the idempotency context", async () => {
    const { service, logger, context } = createThesisImportFixture();

    await service.importFileOnce(object);

    expect(logger.entries).toStrictEqual([
      { level: "info", msg: "processed", fields: { ...context, size: 100, accepted: 2, rejectedStale: 0 } },
    ]);
  });

  it("counts records rejected as stale", async () => {
    const content = JSON.stringify([thesis("a"), thesis("b"), thesis("c")]);
    const { service, calls } = createThesisImportFixture({ content, staleIds: ["a", "c"] });

    await service.importFileOnce(object);

    expect(calls.increments).toStrictEqual([2]);
  });

  it("skips invalid records and saves the valid ones", async () => {
    const content = JSON.stringify([thesis("a"), { id: "broken" }, thesis("b")]);
    const { service, calls, logger } = createThesisImportFixture({ content });

    await service.importFileOnce(object);

    expect(calls.saves).toStrictEqual([thesis("a"), thesis("b")]);
    expect(logger.messages("warn")).toStrictEqual(["invalid records skipped"]);
  });

  for (const [name, content] of [
    ["is not valid JSON", "{oops"],
    ["is not an array", "{}"],
  ] as const) {
    it(`completes without writes or a "processed" log when the file ${name}`, async () => {
      const { service, calls, logger } = createThesisImportFixture({ content });

      await service.importFileOnce(object);

      expect(calls.saves).toStrictEqual([]);
      expect(calls.increments).toStrictEqual([]);
      expect(logger.messages("warn")).toStrictEqual(["invalid input file, nothing processed"]);
      expect(logger.messages("info")).toStrictEqual([]);
    });
  }

  for (const failure of ["readError", "saveError"] as const) {
    it(`propagates ${failure} to the idempotency guard`, async () => {
      const error = new Error("boom");
      const { service, calls } = createThesisImportFixture({ [failure]: error });

      await expect(service.importFileOnce(object)).rejects.toBe(error);

      expect(calls.increments).toStrictEqual([]);
    });
  }
});
