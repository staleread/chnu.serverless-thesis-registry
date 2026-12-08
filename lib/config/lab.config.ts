/** The deployed Lab 4 resources, as the scripts see them. */
export interface LabConfig {
  region: string;
  account: string;
  bucket: string;
  /** The lab's objects in the bucket. The cleanup empties only this prefix and keeps the bucket. */
  inputPrefix: string;
  table: string;
  queue: string;
  function: string;
  logGroup: string;
}

export const labConfig: LabConfig = {
  region: "us-east-1",
  account: "551162198290",
  bucket: "chnu-serverless-ratushniak-s3-1",
  inputPrefix: "incoming/",
  table: "lab4-db",
  queue: "lab4-failures-queue",
  function: "lab4-master-registry",
  logGroup: "/aws/lambda/lab4-master-registry",
};
