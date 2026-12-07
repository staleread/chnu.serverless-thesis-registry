import { fileURLToPath } from "node:url";

/** The deployed Lab 4 resources, as the scripts see them. */
export interface LabConfig {
  region: string;
  account: string;
  bucket: string;
  table: string;
  queue: string;
  alarms: string[];
  function: string;
  role: string;
  logGroup: string;
  /** Local, git-ignored output of the scripts (transcripts, cleanup state). */
  outDir: string;
}

export const labConfig: LabConfig = {
  region: "us-east-1",
  account: "551162198290",
  bucket: "chnu-serverless-ratushniak-s3-1",
  table: "lab4-db",
  queue: "lab4-failures-queue",
  alarms: ["lab4-lambda-errors-alarm", "lab4-dynamodb-throttles-alarm"],
  function: "lab4-master-registry",
  role: "lab4-master-registry-role-qo3hhdo9",
  logGroup: "/aws/lambda/lab4-master-registry",
  outDir: fileURLToPath(new URL("../../scripts/.out/", import.meta.url)),
};
