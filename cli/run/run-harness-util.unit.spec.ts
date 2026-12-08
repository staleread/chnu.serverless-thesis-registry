import { RunExit, RunFailure } from "./run-failure.util";
import { exitCodeOf, failureMessageOf } from "./run-harness.util";

describe(exitCodeOf, () => {
  it.each([
    { error: new RunExit(2), expected: 2 },
    { error: new RunFailure("stopping"), expected: 1 },
    { error: new TypeError("bug"), expected: 1 },
  ])("should exit with $expected for $error.name", ({ error, expected }) => {
    expect(exitCodeOf(error)).toBe(expected);
  });
});

describe(failureMessageOf, () => {
  it.each([
    { error: new RunExit(2), expected: undefined },
    {
      error: new RunFailure("deployed code does not match mode atomic"),
      expected: "deployed code does not match mode atomic",
    },
    { error: new TypeError("x is undefined"), expected: "TypeError: x is undefined" },
    { error: "thrown text", expected: "thrown text" },
  ])("should describe $error as $expected", ({ error, expected }) => {
    expect(failureMessageOf(error)).toBe(expected);
  });
});
