import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Context, S3Event } from "aws-lambda";
import type { LogFields, Logger } from "./common/logger/json.logger";
import { createHandler } from "./handler";
import type { S3ObjectRef } from "./s3/s3-object.interface";

const event = {
  Records: [
    {
      eventTime: "2026-12-01T00:00:00.000Z",
      s3: { bucket: { name: "test-bucket" }, object: { key: "incoming/batch+1.json", eTag: "etag-1" } },
    },
  ],
} as S3Event;

function setup() {
  const logs: [string, LogFields | undefined][] = [];
  const imported: S3ObjectRef[] = [];
  const order: string[] = [];

  const logger: Logger = {
    info: (msg, fields) => {
      order.push("log");
      logs.push([msg, fields]);
    },
    warn: () => {},
    error: () => {},
  };

  const handler = createHandler(
    {
      async importFileOnce(object) {
        order.push("import");
        imported.push(object);
      },
    },
    logger,
  );

  const invoke = async (input: unknown) => handler(input as S3Event, {} as Context, () => {});

  return { invoke, logs, imported, order };
}

describe("createHandler", () => {
  it("logs the full event before importing its objects", async () => {
    const { invoke, logs, imported, order } = setup();

    await invoke(event);

    assert.deepEqual(logs, [["s3 event received", { event }]]);
    assert.deepEqual(order, ["log", "import"]);
    assert.deepEqual(
      imported.map(({ key }) => key),
      ["incoming/batch 1.json"],
    );
  });

  it("logs a malformed event before rejecting it", async () => {
    const { invoke, logs, imported } = setup();
    const malformed = { foo: "bar" };

    await assert.rejects(invoke(malformed), /Not an S3 event/);

    assert.deepEqual(logs, [["s3 event received", { event: malformed }]]);
    assert.deepEqual(imported, []);
  });
});
