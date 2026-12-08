import { readIntegerEnv } from "./env.util";
import { RunFailure } from "../run/run-failure.util";

describe(readIntegerEnv, () => {
  it.each([
    { env: {}, expected: 480, case: "unset" },
    { env: { LOG_WAIT_SECONDS: "" }, expected: 480, case: "empty" },
    { env: { LOG_WAIT_SECONDS: "60" }, expected: 60, case: "set" },
    { env: { LOG_WAIT_SECONDS: "0" }, expected: 0, case: "zero" },
  ])("should read the value when $case", ({ env, expected }) => {
    expect(readIntegerEnv(env, "LOG_WAIT_SECONDS", 480)).toBe(expected);
  });

  it.each(["-1", "1.5", "ten", " 5"])("should reject %j", (value) => {
    expect(() => readIntegerEnv({ LOG_WAIT_SECONDS: value }, "LOG_WAIT_SECONDS", 480)).toThrow(
      "LOG_WAIT_SECONDS must be a non-negative integer",
    );
  });

  it("should reject a value below the minimum", () => {
    expect(() => readIntegerEnv({ RECORDS_PER_FILE: "0" }, "RECORDS_PER_FILE", 5, 1)).toThrow(RunFailure);
  });
});
