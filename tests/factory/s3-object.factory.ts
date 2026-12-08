import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";

export function createS3ObjectRef(overrides: Partial<S3ObjectRef> = {}): S3ObjectRef {
  return {
    bucket: "test-bucket",
    key: "incoming/batch.json",
    eTag: "etag-1",
    versionId: null,
    size: 100,
    eventTime: null,
    ...overrides,
  };
}
