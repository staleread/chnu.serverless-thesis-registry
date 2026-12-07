import type { Logger } from "@common/logger/json.logger";
import type { PolicyUsage } from "@common/iam/iam-managed-policy.resource";
import { PolicyArnsState } from "@lib/lab-cleanup/policy-arns.state";
import { PolicyCandidates } from "@lib/lab-cleanup/policy-candidates";
import type { LabResources } from "@lib/lab-resources";

export interface CleanupPlan {
  roleExists: boolean;
  /** Everything attached to the role; all of it is detached, only `policies` may be deleted. */
  attached: string[];
  policies: { arn: string; usage: PolicyUsage }[];
}

/**
 * Deletes all Lab 4 resources in a fixed order: bucket, table, queue, alarms, function,
 * managed policies and role, log group. Safe to re-run: resources that are already gone
 * are skipped. Any other error (AccessDenied included) stops the cleanup.
 */
export class LabCleanup {
  private readonly candidates: PolicyCandidates;
  private readonly state: PolicyArnsState;

  constructor(
    private readonly lab: LabResources,
    private readonly logger: Logger,
  ) {
    this.candidates = new PolicyCandidates(lab.config.account);
    this.state = new PolicyArnsState(lab.config.outDir);
  }

  /** Read-only: checks the caller's account and works out what would be deleted. */
  async plan(policyArnsOverride?: string[]): Promise<CleanupPlan> {
    this.logger.info(`caller: ${await this.lab.account.assertCaller()}`);

    const roleExists = await this.lab.role.exists();
    const attached = roleExists ? await this.lab.role.attachedPolicyArns() : [];
    const arns = this.candidates.resolve({
      attached,
      saved: policyArnsOverride ? [] : await this.state.load(),
      override: policyArnsOverride,
    });

    const policies = [];

    for (const arn of arns) {
      policies.push({ arn, usage: await this.lab.policy(arn).usage(this.lab.role.name) });
    }

    return { roleExists, attached, policies };
  }

  describe({ roleExists, attached, policies }: CleanupPlan): string {
    const { config } = this.lab;
    const candidateArns = new Set(policies.map(({ arn }) => arn));
    const usageLabel: Record<PolicyUsage, string> = {
      free: "delete",
      shared: "KEEP (also used elsewhere)",
      missing: "already gone",
    };

    return [
      "",
      `The following will be PERMANENTLY DELETED in account ${config.account}, region ${config.region}:`,
      `  S3 bucket (all objects, versions, delete markers): ${config.bucket}`,
      `  DynamoDB table: ${config.table}`,
      `  SQS queue (with its messages): ${config.queue}`,
      `  CloudWatch alarms: ${config.alarms.join(" ")}`,
      `  Lambda function: ${config.function}`,
      `  IAM role: ${config.role}${roleExists ? "" : " (already gone)"}`,
      `  CloudWatch log group: ${config.logGroup}`,
      "  IAM customer-managed policies:",
      ...policies.map(({ arn, usage }) => `    ${usageLabel[usage]}: ${arn}`),
      ...(policies.length === 0
        ? ["    none found. If the lab policy was already detached, abort and set POLICY_ARNS."]
        : []),
      ...attached
        .filter((arn) => !candidateArns.has(arn))
        .map((arn) => `  Only detached from the role, NOT deleted: ${arn}`),
    ].join("\n");
  }

  /** Destructive. Call only after the plan has been shown and confirmed. */
  async run(plan: CleanupPlan): Promise<void> {
    if (plan.policies.length > 0) {
      await this.state.save(plan.policies.map(({ arn }) => arn));
    }

    await this.deleteBucket();
    await this.deleteTable();
    await this.deleteQueue();
    await this.deleteAlarms();
    await this.deleteFunction();
    await this.deletePoliciesAndRole(plan);
    await this.deleteLogGroup();

    await this.state.clear();
  }

  private async deleteBucket(): Promise<void> {
    const { bucket } = this.lab;

    this.logger.info(`1/7 S3 bucket ${bucket.name}`);

    if (!(await bucket.exists())) {
      this.logger.info("bucket already gone");
      return;
    }

    const { deletedVersions, abortedUploads } = await bucket.empty();

    this.logger.info(
      `deleted ${deletedVersions} object versions / delete markers, aborted ${abortedUploads} multipart uploads`,
    );
    await bucket.delete();
    this.logger.info("bucket deleted");
  }

  private async deleteTable(): Promise<void> {
    this.logger.info(`2/7 DynamoDB table ${this.lab.table.name}`);
    this.logger.info((await this.lab.table.delete()) ? "table deleted" : "table already gone");
  }

  private async deleteQueue(): Promise<void> {
    this.logger.info(`3/7 SQS queue ${this.lab.queue.name}`);
    this.logger.info((await this.lab.queue.delete()) ? "queue deleted" : "queue already gone");
  }

  private async deleteAlarms(): Promise<void> {
    this.logger.info("4/7 CloudWatch alarms");

    for (const alarm of this.lab.alarms) {
      this.logger.info(`alarm ${alarm.name} ${(await alarm.delete()) ? "deleted" : "already gone"}`);
    }
  }

  private async deleteFunction(): Promise<void> {
    this.logger.info(`5/7 Lambda function ${this.lab.lambdaFunction.name}`);
    this.logger.info((await this.lab.lambdaFunction.delete()) ? "function deleted" : "function already gone");
  }

  private async deletePoliciesAndRole({ roleExists, attached, policies }: CleanupPlan): Promise<void> {
    const { role } = this.lab;

    this.logger.info(`6/7 IAM managed policies and role ${role.name}`);

    if (roleExists) {
      for (const arn of attached) {
        if (await role.detachPolicy(arn)) this.logger.info(`detached ${arn}`);
      }
    }

    for (const { arn } of policies) {
      const policy = this.lab.policy(arn);
      // Re-checked: the plan was made before anything was detached.
      const usage = await policy.usage(role.name);

      if (usage === "missing") {
        this.logger.info(`policy already gone: ${arn}`);
      } else if (usage === "shared") {
        this.logger.info(`KEPT, used elsewhere: ${arn}`);
      } else {
        const { deleted, deletedVersions } = await policy.delete();

        for (const version of deletedVersions) this.logger.info(`deleted version ${version} of ${arn}`);
        if (deleted) this.logger.info(`deleted policy ${arn}`);
      }
    }

    if (!roleExists) {
      this.logger.info("role already gone");
      return;
    }

    for (const name of await role.inlinePolicyNames()) {
      if (await role.deleteInlinePolicy(name)) this.logger.info(`deleted inline policy ${name}`);
    }

    if (await role.delete()) this.logger.info("role deleted");
  }

  private async deleteLogGroup(): Promise<void> {
    this.logger.info(`7/7 log group ${this.lab.logGroup.name}`);
    this.logger.info((await this.lab.logGroup.delete()) ? "log group deleted" : "log group already gone");
  }
}
