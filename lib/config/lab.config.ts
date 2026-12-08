export interface LabConfig {
  region: string;
  account: string;
  bucket: string;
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
