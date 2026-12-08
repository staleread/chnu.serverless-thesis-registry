import { describe, expect, it } from "vitest";
import { PolicyCandidates } from "./policy-candidates";

const own = (name: string) => `arn:aws:iam::111122223333:policy/${name}`;
const awsManaged = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole";
const foreign = "arn:aws:iam::999999999999:policy/other";

const candidates = new PolicyCandidates("111122223333");

describe("PolicyCandidates.resolve", () => {
  it("takes own policies from the role and the saved state, without duplicates", () => {
    expect(
      candidates.resolve({ attached: [own("a"), awsManaged, own("b")], saved: [own("b"), own("c")] }),
    ).toStrictEqual([own("a"), own("b"), own("c")]);
  });

  it("never selects AWS-managed or other accounts' policies", () => {
    expect(candidates.resolve({ attached: [awsManaged], saved: [foreign] })).toStrictEqual([]);
  });

  it("uses only the override when given", () => {
    expect(candidates.resolve({ attached: [own("a")], saved: [own("b")], override: [own("x")] })).toStrictEqual([
      own("x"),
    ]);
  });

  for (const arn of [awsManaged, foreign, "not-an-arn"]) {
    it(`rejects an override containing ${arn}`, () => {
      expect(() => candidates.resolve({ attached: [], saved: [], override: [own("x"), arn] })).toThrow(
        /is not a customer-managed policy of account 111122223333/,
      );
    });
  }

  it("does not treat a longer account id with the same prefix as own", () => {
    expect(candidates.isOwn("arn:aws:iam::1111222233334:policy/x")).toBe(false);
  });
});
