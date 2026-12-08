import {
  DeleteRoleCommand,
  DeleteRolePolicyCommand,
  DetachRolePolicyCommand,
  GetRoleCommand,
  NoSuchEntityException,
  paginateListAttachedRolePolicies,
  paginateListRolePolicies,
  type IAMClient,
} from "@aws-sdk/client-iam";
import { ifExists } from "@infrastructure/aws/if-exists.util";

export class IamRole {
  constructor(
    private readonly client: IAMClient,
    readonly name: string,
  ) {}

  async exists(): Promise<boolean> {
    const role = await ifExists(
      () => this.client.send(new GetRoleCommand({ RoleName: this.name })),
      NoSuchEntityException,
    );

    return role !== undefined;
  }

  async attachedPolicyArns(): Promise<string[]> {
    const arns: string[] = [];

    for await (const page of paginateListAttachedRolePolicies({ client: this.client }, { RoleName: this.name })) {
      for (const { PolicyArn } of page.AttachedPolicies ?? []) {
        if (PolicyArn) arns.push(PolicyArn);
      }
    }

    return arns;
  }

  async inlinePolicyNames(): Promise<string[]> {
    const names: string[] = [];

    for await (const page of paginateListRolePolicies({ client: this.client }, { RoleName: this.name })) {
      names.push(...(page.PolicyNames ?? []));
    }

    return names;
  }

  /** Detaching never deletes the policy. Returns false when it was not attached (or the role is gone). */
  async detachPolicy(arn: string): Promise<boolean> {
    const result = await ifExists(
      () => this.client.send(new DetachRolePolicyCommand({ RoleName: this.name, PolicyArn: arn })),
      NoSuchEntityException,
    );

    return result !== undefined;
  }

  async deleteInlinePolicy(name: string): Promise<boolean> {
    const result = await ifExists(
      () => this.client.send(new DeleteRolePolicyCommand({ RoleName: this.name, PolicyName: name })),
      NoSuchEntityException,
    );

    return result !== undefined;
  }

  /** The role must have no attached or inline policies left. Returns false when already gone. */
  async delete(): Promise<boolean> {
    const result = await ifExists(
      () => this.client.send(new DeleteRoleCommand({ RoleName: this.name })),
      NoSuchEntityException,
    );

    return result !== undefined;
  }
}
