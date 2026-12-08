import {
  DescribeAlarmsCommand,
  GetMetricStatisticsCommand,
  type CloudWatchClient,
  type DescribeAlarmsCommandOutput,
  type GetMetricStatisticsCommandInput,
  type GetMetricStatisticsCommandOutput,
} from "@aws-sdk/client-cloudwatch";

export class CloudWatchMetrics {
  constructor(private readonly client: CloudWatchClient) {}

  statistics(input: GetMetricStatisticsCommandInput): Promise<GetMetricStatisticsCommandOutput> {
    return this.client.send(new GetMetricStatisticsCommand(input));
  }

  alarms(names: string[]): Promise<DescribeAlarmsCommandOutput> {
    return this.client.send(new DescribeAlarmsCommand({ AlarmNames: names }));
  }
}
