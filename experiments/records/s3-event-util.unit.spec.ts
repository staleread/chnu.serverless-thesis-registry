import { createLogEvent } from "@tests/factory/log-event.factory";
import { createS3Event, createS3EventReceivedLogEvent } from "@tests/factory/s3-event.factory";
import {
  decodeS3Key,
  findReceivedS3Event,
  idempotencyKeysOf,
  isS3EventForBucket,
  missingObjectEvent,
  redactIdentityFields,
  tryJson,
} from "./s3-event.util";

describe(decodeS3Key, () => {
  it.each([
    { raw: "incoming/plain.json", expected: "incoming/plain.json" },
    { raw: "incoming/with+space.json", expected: "incoming/with space.json" },
    { raw: "incoming/a%2Bb.json", expected: "incoming/a+b.json" },
    { raw: "incoming/%D1%84%D0%B0%D0%B9%D0%BB.json", expected: "incoming/файл.json" },
    { raw: "incoming/100%.json", expected: "incoming/100%.json" },
  ])("should decode $raw", ({ raw, expected }) => {
    expect(decodeS3Key(raw)).toBe(expected);
  });
});

describe(isS3EventForBucket, () => {
  it("should accept an event of the bucket with a key and an eTag", () => {
    expect(isS3EventForBucket(createS3Event(), "test-bucket")).toBe(true);
  });

  it.each([
    { case: "another bucket", event: createS3Event({ bucket: "other" }) },
    { case: "no versionId and no eTag", event: createS3Event({ eTag: null }) },
    { case: "no records", event: { Records: [] } },
    { case: "not an object", event: "text" },
  ])("should reject $case", ({ event }) => {
    expect(isS3EventForBucket(event, "test-bucket")).toBe(false);
  });
});

describe(idempotencyKeysOf, () => {
  it.each([
    {
      case: "the eTag",
      event: createS3Event({ key: "incoming/a+b.json" }),
      expected: "test-bucket/incoming/a b.json#etag-1",
    },
    {
      case: "the versionId first",
      event: createS3Event({ versionId: "v1" }),
      expected: "test-bucket/incoming/batch.json#v1",
    },
  ])("should build the key with $case", ({ event, expected }) => {
    expect(idempotencyKeysOf(event, "test-bucket")).toStrictEqual([expected]);
  });
});

describe(tryJson, () => {
  it.each([
    { case: "JSON text", value: '{"a":1}', expected: { a: 1 } },
    { case: "JSON after a text prefix", value: 'INFO event: {"a":1}', expected: { a: 1 } },
    { case: "plain text", value: "no json here", expected: "no json here" },
    { case: "JSON null", value: "null", expected: "null" },
    { case: "a non-string", value: { a: 1 }, expected: { a: 1 } },
  ])("should handle $case", ({ value, expected }) => {
    expect(tryJson(value)).toStrictEqual(expected);
  });
});

describe(findReceivedS3Event, () => {
  it("should return the last matching line and its event", () => {
    const first = createS3EventReceivedLogEvent("incoming/exp-a-seed-1.json");
    const last = createS3EventReceivedLogEvent("incoming/exp-a-seed-2.json");

    expect(findReceivedS3Event([first, last], "exp-a-seed")?.line).toBe(last);
  });

  it("should read an event that is JSON-encoded as a string", () => {
    expect(findReceivedS3Event([createS3EventReceivedLogEvent("incoming/x.json", true)], "")?.event).toStrictEqual(
      createS3Event({ key: "incoming/x.json" }),
    );
  });

  it("should skip lines whose key does not contain the filter", () => {
    expect(findReceivedS3Event([createS3EventReceivedLogEvent("incoming/other.json")], "exp-a-seed")).toBeUndefined();
  });

  it("should skip other messages", () => {
    const other = createLogEvent({ message: JSON.stringify({ message: { msg: "processed" } }) });

    expect(findReceivedS3Event([other], "")).toBeUndefined();
  });
});

describe(redactIdentityFields, () => {
  it("should mask principalId and sourceIPAddress at any depth", () => {
    const redacted = redactIdentityFields(createS3Event()) as ReturnType<typeof createS3Event>;

    expect(redacted.Records[0]?.userIdentity.principalId).toBe("REDACTED");
    expect(redacted.Records[0]?.requestParameters.sourceIPAddress).toBe("REDACTED");
  });

  it("should keep the other fields", () => {
    const redacted = redactIdentityFields(createS3Event()) as ReturnType<typeof createS3Event>;

    expect(redacted.Records[0]?.s3).toStrictEqual(createS3Event().Records[0]?.s3);
  });
});

const MISSING_OBJECT = {
  region: "us-east-1",
  bucket: "test-bucket",
  key: "incoming/missing.json",
  eTag: "abc",
  configurationId: "rule",
  eventTime: "2026-12-01T06:00:00.000Z",
};

describe(missingObjectEvent, () => {
  it("should describe an ObjectCreated:Put of the given object", () => {
    const event = missingObjectEvent(MISSING_OBJECT);

    expect(event.Records[0]?.eventName).toBe("ObjectCreated:Put");
    expect(event.Records[0]?.s3.bucket).toStrictEqual({ name: "test-bucket", arn: "arn:aws:s3:::test-bucket" });
    expect(event.Records[0]?.s3.object).toStrictEqual({ key: "incoming/missing.json", size: 1, eTag: "abc" });
  });

  it("should be an event the experiment accepts for the bucket", () => {
    const event = missingObjectEvent(MISSING_OBJECT);

    expect(isS3EventForBucket(event, "test-bucket")).toBe(true);
  });
});
