import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";

export function buildIdempotencyKey({ bucket, key, versionId, eTag }: S3ObjectRef): string {
  const version = versionId ?? eTag;

  if (!version) {
    throw new Error("Cannot build idempotency key: neither versionId nor eTag present");
  }

  return `${bucket}/${key}#${version}`;
}
