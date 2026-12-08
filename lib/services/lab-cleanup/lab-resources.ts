import { CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { SQSClient } from "@aws-sdk/client-sqs";
import { STSClient } from "@aws-sdk/client-sts";
import { LambdaFunction } from "@infrastructure/compute/lambda-function.resource";
import { AwsAccount } from "@infrastructure/iam/aws-account.resource";
import { SqsQueue } from "@infrastructure/messaging/sqs-queue.resource";
import { LogGroup } from "@infrastructure/observability/log-group.resource";
import { DynamoDbTable } from "@infrastructure/storage/dynamodb/dynamodb-table.resource";
import { S3Bucket } from "@infrastructure/storage/s3/s3-bucket.resource";
import type { LabConfig } from "@config/lab.config";

/** Handles to the deployed Lab 4 resources. Credentials come from the default chain (AWS_PROFILE). */
export class LabResources {
  readonly account: AwsAccount;
  readonly bucket: S3Bucket;
  readonly table: DynamoDbTable;
  readonly queue: SqsQueue;
  readonly lambdaFunction: LambdaFunction;
  readonly logGroup: LogGroup;

  constructor(readonly config: LabConfig) {
    const { region, account } = config;

    this.account = new AwsAccount(new STSClient({ region }), account);
    this.bucket = new S3Bucket(new S3Client({ region }), config.bucket, account);
    this.table = new DynamoDbTable(new DynamoDBClient({ region }), config.table);
    this.queue = new SqsQueue(new SQSClient({ region }), config.queue, account);
    this.lambdaFunction = new LambdaFunction(new LambdaClient({ region }), config.function);
    this.logGroup = new LogGroup(new CloudWatchLogsClient({ region }), config.logGroup);
  }
}
