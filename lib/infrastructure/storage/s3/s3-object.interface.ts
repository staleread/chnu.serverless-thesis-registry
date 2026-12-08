export interface S3ObjectRef {
  bucket: string;
  key: string;
  eTag: string | null;
  versionId: string | null;
  size: number | null;
  eventTime: string | null;
}
