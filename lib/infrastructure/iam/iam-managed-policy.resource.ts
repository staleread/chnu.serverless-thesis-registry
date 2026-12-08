import {
  DeletePolicyCommand,
  DeletePolicyVersionCommand,
  GetPolicyCommand,
  NoSuchEntityException,
  paginateListEntitiesForPolicy,
  paginateListPolicyVersions,
  type IAMClient,
} from "@aws-sdk/client-iam";
import { ifExists } from "@infrastructure/aws/if-exists.util";

/**
 * missing: the policy does not exist;
 * free:    attached to nothing, or only to the given role;
 * shared:  also used by another user, group or role, or as a permissions boundary.
 */
export type PolicyUsage = "missing" | "free" | "shared";

export interface PolicyDeletion {
  deleted: boolean;
  deletedVersions: string[];
}

export class IamManagedPolicy {
  constructor(
    private readonly client: IAMClient,
    readonly arn: string,
  ) {}

  async usage(ownerRole: string): Promise<PolicyUsage> {
    const found = await ifExists(
      () => this.client.send(new GetPolicyCommand({ PolicyArn: this.arn })),
      NoSuchEntityException,
    );

    if (!found) return "missing";
    if ((found.Policy?.PermissionsBoundaryUsageCount ?? 0) > 0) return "shared";

    for await (const page of paginateListEntitiesForPolicy({ client: this.client }, { PolicyArn: this.arn })) {
      const otherRoles = (page.PolicyRoles ?? []).filter(({ RoleName }) => RoleName !== ownerRole);

      if ((page.PolicyUsers?.length ?? 0) + (page.PolicyGroups?.length ?? 0) + otherRoles.length > 0) {
        return "shared";
      }
    }

    return "free";
  }

  /** Deletes the non-default versions first, as IAM requires, then the policy. */
  async delete(): Promise<PolicyDeletion> {
    const deletedVersions: string[] = [];

    for await (const page of paginateListPolicyVersions({ client: this.client }, { PolicyArn: this.arn })) {
      for (const { VersionId, IsDefaultVersion } of page.Versions ?? []) {
        if (!VersionId || IsDefaultVersion) continue;

        const result = await ifExists(
          () => this.client.send(new DeletePolicyVersionCommand({ PolicyArn: this.arn, VersionId })),
          NoSuchEntityException,
        );

        if (result) deletedVersions.push(VersionId);
      }
    }

    const result = await ifExists(
      () => this.client.send(new DeletePolicyCommand({ PolicyArn: this.arn })),
      NoSuchEntityException,
    );

    return { deleted: result !== undefined, deletedVersions };
  }
}
