import type { S3Event } from "aws-lambda";
import { S3EventParser } from "./s3-event.parser";

const parser = new S3EventParser();

describe(S3EventParser.prototype.parse, () => {
  it("should map each record to an object reference with a decoded key", () => {
    const event = {
      Records: [
        {
          eventTime: "2026-12-01T00:00:00.000Z",
          s3: {
            bucket: { name: "test-bucket" },
            object: { key: "incoming/batch+1%2Bx.json", eTag: "etag-1", versionId: "v1", size: 42 },
          },
        },
      ],
    } as S3Event;

    expect(parser.parse(event)).toStrictEqual([
      {
        bucket: "test-bucket",
        key: "incoming/batch 1+x.json",
        eTag: "etag-1",
        versionId: "v1",
        size: 42,
        eventTime: "2026-12-01T00:00:00.000Z",
      },
    ]);
  });

  it("should use null for missing optional fields", () => {
    const event = { Records: [{ s3: { bucket: { name: "b" }, object: { key: "k" } } }] } as S3Event;

    expect(parser.parse(event)).toStrictEqual([
      { bucket: "b", key: "k", eTag: null, versionId: null, size: null, eventTime: null },
    ]);
  });

  it("should reject an event without a Records array", () => {
    expect(() => parser.parse({ foo: "bar" } as unknown as S3Event)).toThrow(/Not an S3 event/);
  });

  it("should reject a record without a bucket name or object key", () => {
    const event = { Records: [{ s3: { bucket: { name: "b" }, object: {} } }] } as unknown as S3Event;

    expect(() => parser.parse(event)).toThrow(/Malformed S3 record at index 0/);
  });
});
