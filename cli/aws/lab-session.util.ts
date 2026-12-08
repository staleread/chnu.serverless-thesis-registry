import { readFile, writeFile } from "node:fs/promises";
import type { AttributeValue } from "@aws-sdk/client-dynamodb";
import type { Dimension, MetricAlarm, Statistic } from "@aws-sdk/client-cloudwatch";
import { labConfig } from "@config/lab.config";
import { LabResources } from "@services/lab-cleanup/lab-resources";
import { readIntegerEnv } from "../input/env.util";
import { quietly, recordAwsCalls } from "./aws-call-recorder.util";
import { formatLogLine, toLogEvents, type LogEvent } from "@infrastructure/observability/lambda-log.parser";
import { log, print, section } from "../run/output.util";
import { fail } from "../run/run-failure.util";
import { currentSignal } from "../run/run-signal.util";

export type DynamoItem = Record<string, AttributeValue>;

const METRIC_PERIOD_SECONDS = 60;

export function nowMs(): number {
  return Date.now();
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export function isoSeconds(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString().replace(".000Z", "Z");
}

/** Whole CloudWatch minutes: from the minute of start to the end of the minute of end. */
export function metricsWindow(startSeconds: number, endSeconds: number): { start: string; end: string } {
  return {
    start: isoSeconds(Math.floor(startSeconds / METRIC_PERIOD_SECONDS) * METRIC_PERIOD_SECONDS),
    end: isoSeconds((Math.floor(endSeconds / METRIC_PERIOD_SECONDS) + 1) * METRIC_PERIOD_SECONDS),
  };
}

export function alarmLines(alarms: MetricAlarm[]): string[] {
  return alarms.map(
    ({ AlarmName, StateValue, StateUpdatedTimestamp }) =>
      `  ${AlarmName}: ${StateValue} (since ${StateUpdatedTimestamp?.toISOString()})`,
  );
}

/** Seconds the local clock is ahead of AWS, from the Date header of a regional endpoint. */
export function clockSkewSeconds(localSeconds: number, awsDateHeader: string | null): number | undefined {
  const awsMillis = awsDateHeader ? Date.parse(awsDateHeader) : Number.NaN;

  return Number.isNaN(awsMillis) ? undefined : localSeconds - Math.floor(awsMillis / 1000);
}

export function printLogs(events: LogEvent[]): void {
  if (events.length === 0) {
    log("(no log lines)");
    return;
  }

  print(events.map((event) => `${formatLogLine(event)}\n`).join(""));
}

/** The AWS helpers of the scripts: every call is echoed with its raw output unless made quietly. */
export class LabSession {
  readonly config = labConfig;
  readonly lab = new LabResources(labConfig, recordAwsCalls);
  readonly pollSeconds = readIntegerEnv(process.env, "POLL_SECONDS", 10);

  async upload(file: string, key: string): Promise<void> {
    await this.lab.bucket.putObject(key, await readFile(file), "application/json");
  }

  async invokeAsync(payloadFile: string, responseFile: string): Promise<void> {
    const { StatusCode, Payload } = await this.lab.lambdaFunction.invokeAsync(await readFile(payloadFile));

    await writeFile(responseFile, Payload ?? new Uint8Array());

    if (StatusCode !== 202) fail("async invoke was not accepted (expected StatusCode 202)");
  }

  async getItem(pk: string): Promise<DynamoItem | undefined> {
    const { Item } = await this.lab.table.getItem({ PK: { S: pk } });

    if (!Item) log(`(no item with PK=${pk})`);

    return Item;
  }

  async readCounter(): Promise<number> {
    const item = await this.getItem(this.config.rejectionCounterPk);
    const counter = Number(item?.rejectedCount?.N ?? "0");

    log(`rejectedCount = ${counter}`);

    return counter;
  }

  async showAlarms(): Promise<void> {
    const { alarms } = this.config;
    const { MetricAlarms = [] } = await this.lab.metrics.alarms(alarms);

    if (MetricAlarms.length !== alarms.length) {
      log(`WARNING: expected ${alarms.length} metric alarms, found ${MetricAlarms.length}`);
    }

    print(
      alarmLines(MetricAlarms)
        .map((line) => `${line}\n`)
        .join(""),
    );
  }

  async fetchLogs(startMs: number, filterPattern?: string): Promise<LogEvent[]> {
    return toLogEvents(await quietly(() => this.lab.logGroup.filterEvents(startMs, filterPattern)));
  }

  async printMetrics(startSeconds: number, endSeconds: number): Promise<void> {
    const { start, end } = metricsWindow(startSeconds, endSeconds);
    const fn: Dimension = { Name: "FunctionName", Value: this.config.function };
    const tb: Dimension = { Name: "TableName", Value: this.config.table };

    section(`metrics, 1-minute period, ${start} .. ${end} (empty Datapoints = nothing published, or not yet)`);

    const metric = (namespace: string, name: string, statistic: Statistic, ...dimensions: Dimension[]) =>
      this.lab.metrics.statistics({
        Namespace: namespace,
        MetricName: name,
        Statistics: [statistic],
        Period: METRIC_PERIOD_SECONDS,
        StartTime: new Date(start),
        EndTime: new Date(end),
        Dimensions: dimensions,
      });

    await metric("AWS/DynamoDB", "ConsumedWriteCapacityUnits", "Sum", tb);
    await metric("AWS/Lambda", "Invocations", "Sum", fn);
    await metric("AWS/Lambda", "ConcurrentExecutions", "Maximum", fn);
    await metric("AWS/Lambda", "Errors", "Sum", fn);
    await metric("AWS/Lambda", "Throttles", "Sum", fn);
    await metric("AWS/DynamoDB", "WriteThrottleEvents", "Sum", tb);
    await metric("AWS/DynamoDB", "ReadThrottleEvents", "Sum", tb);

    for (const operation of ["PutItem", "UpdateItem", "GetItem"]) {
      await metric("AWS/DynamoDB", "ThrottledRequests", "Sum", tb, { Name: "Operation", Value: operation });
    }
  }

  async awsClockSkew(): Promise<number> {
    const response = await fetch(`https://dynamodb.${this.config.region}.amazonaws.com/`, {
      method: "HEAD",
      signal: currentSignal(),
    }).catch(() => undefined);

    return (
      clockSkewSeconds(nowSeconds(), response?.headers.get("date") ?? null) ?? fail("cannot read the AWS server time")
    );
  }
}
