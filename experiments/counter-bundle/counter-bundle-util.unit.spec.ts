import { codeSha256, counterModeOf } from "./counter-bundle.util";

describe(codeSha256, () => {
  it("should return the base64 SHA-256 that Lambda reports as CodeSha256", () => {
    expect(codeSha256(new Uint8Array())).toBe("47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=");
  });
});

describe(counterModeOf, () => {
  const shas = { atomic: "sha-atomic", "non-atomic": "sha-non-atomic" };

  it.each([
    { sha: "sha-atomic", expected: "atomic" },
    { sha: "sha-non-atomic", expected: "non-atomic" },
    { sha: "sha-hand-deployed", expected: "unknown" },
  ])("should map $sha to $expected", ({ sha, expected }) => {
    expect(counterModeOf(sha, shas)).toBe(expected);
  });
});
