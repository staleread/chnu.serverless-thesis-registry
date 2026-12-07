import { describe, expect, it } from "vitest";
import {
  DeletePolicyCommand,
  DeletePolicyVersionCommand,
  GetPolicyCommand,
  IAMClient,
  ListEntitiesForPolicyCommand,
  ListPolicyVersionsCommand,
  NoSuchEntityException,
  type ListEntitiesForPolicyCommandOutput,
} from "@aws-sdk/client-iam";
import { IamManagedPolicy } from "./iam-managed-policy.resource";

const arn = "arn:aws:iam::111122223333:policy/lab";
const notFound = () => new NoSuchEntityException({ message: "not found", $metadata: {} });

interface Fake {
  exists?: boolean;
  boundaryUsage?: number;
  entities?: Partial<ListEntitiesForPolicyCommandOutput>[];
  versions?: { VersionId: string; IsDefaultVersion: boolean }[];
}

function setup({ exists = true, boundaryUsage = 0, entities = [{}], versions = [] }: Fake = {}) {
  const sent: unknown[] = [];
  // Paginators require a real client instance, so only send() is replaced.
  const client = new IAMClient({ region: "us-east-1" });

  client.send = (async (command: unknown) => {
    sent.push(command);

    if (command instanceof GetPolicyCommand) {
      if (!exists) throw notFound();
      return { Policy: { PermissionsBoundaryUsageCount: boundaryUsage } };
    }
    if (command instanceof ListEntitiesForPolicyCommand) {
      // Like IAM, a Marker is returned only when there is a next page.
      const index = Number(command.input.Marker ?? 0);
      const hasNext = index + 1 < entities.length;
      return { ...entities[index], IsTruncated: hasNext, Marker: hasNext ? String(index + 1) : undefined };
    }
    if (command instanceof ListPolicyVersionsCommand) return { Versions: versions };
    return {};
  }) as IAMClient["send"];

  return { policy: new IamManagedPolicy(client, arn), sent };
}

describe("IamManagedPolicy.usage", () => {
  it("is missing when the policy does not exist", async () => {
    expect(await setup({ exists: false }).policy.usage("lab-role")).toBe("missing");
  });

  it("is free when attached to nothing", async () => {
    expect(await setup().policy.usage("lab-role")).toBe("free");
  });

  it("is free when attached only to the lab role", async () => {
    const { policy } = setup({ entities: [{ PolicyRoles: [{ RoleName: "lab-role" }] }] });

    expect(await policy.usage("lab-role")).toBe("free");
  });

  const sharedCases: [string, Partial<ListEntitiesForPolicyCommandOutput>[]][] = [
    ["another role", [{ PolicyRoles: [{ RoleName: "lab-role" }, { RoleName: "other" }] }]],
    ["a user", [{ PolicyUsers: [{ UserName: "someone" }] }]],
    ["a group", [{ PolicyGroups: [{ GroupName: "admins" }] }]],
    [
      "another role on a later page",
      [{ PolicyRoles: [{ RoleName: "lab-role" }] }, { PolicyRoles: [{ RoleName: "x" }] }],
    ],
  ];

  for (const [name, entities] of sharedCases) {
    it(`is shared when also attached to ${name}`, async () => {
      expect(await setup({ entities }).policy.usage("lab-role")).toBe("shared");
    });
  }

  it("is shared when used as a permissions boundary", async () => {
    expect(await setup({ boundaryUsage: 1 }).policy.usage("lab-role")).toBe("shared");
  });
});

describe("IamManagedPolicy.delete", () => {
  it("deletes the non-default versions before the policy", async () => {
    const { policy, sent } = setup({
      versions: [
        { VersionId: "v1", IsDefaultVersion: false },
        { VersionId: "v2", IsDefaultVersion: true },
      ],
    });

    expect(await policy.delete()).toStrictEqual({ deleted: true, deletedVersions: ["v1"] });
    expect(
      sent
        .filter((c) => c instanceof DeletePolicyVersionCommand || c instanceof DeletePolicyCommand)
        .map((c) => c.constructor.name),
    ).toStrictEqual(["DeletePolicyVersionCommand", "DeletePolicyCommand"]);
  });
});
