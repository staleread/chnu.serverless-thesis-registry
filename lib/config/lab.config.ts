export interface LabConfig {
  region: string;
  account: string;
  bucket: string;
  inputPrefix: string;
  notificationName: string;
  table: string;
  rejectionCounterPk: string;
  queue: string;
  function: string;
  logGroup: string;
  alarms: string[];
}

export const labConfig: LabConfig = {
  region: "us-east-1",
  account: "551162198290",
  bucket: "chnu-serverless-ratushniak-s3-1",
  inputPrefix: "incoming/",
  notificationName: "94c3fac0-cb2a-475d-bfb0-9c66e96a291e",
  table: "lab4-db",
  rejectionCounterPk: "STAT#rejected_updates",
  queue: "lab4-failures-queue",
  function: "lab4-master-registry",
  logGroup: "/aws/lambda/lab4-master-registry",
  alarms: ["lab4-lambda-errors-alarm", "lab4-dynamodb-throttles-alarm"],
};
