import { expectNoArguments, parseChoice, parseSaveEventArgs, parseUtcTime, resolveUserPath } from "./cli-args.util";

describe(expectNoArguments, () => {
  it("should reject any argument with the usage", () => {
    expect(() => expectNoArguments(["x"], "pnpm exp:b (no arguments)")).toThrow("usage: pnpm exp:b (no arguments)");
  });
});

describe(parseChoice, () => {
  const modes = ["atomic", "non-atomic"] as const;

  it("should return the single allowed argument", () => {
    expect(parseChoice(["non-atomic"], modes, "u")).toBe("non-atomic");
  });

  it.each([[[]], [["fast"]], [["atomic", "atomic"]]])("should reject %j", (args) => {
    expect(() => parseChoice(args, modes, "pnpm exp:c atomic|non-atomic")).toThrow(
      "usage: pnpm exp:c atomic|non-atomic",
    );
  });
});

describe(parseUtcTime, () => {
  it.each([
    { text: "2026-12-01T10:00:00Z", expected: 1_796_119_200 },
    { text: "2026-12-01T10:00:00", expected: 1_796_119_200 },
    { text: "2026-12-01T12:00:00+02:00", expected: 1_796_119_200 },
    { text: "2026-12-01", expected: 1_796_083_200 },
  ])("should read $text as UTC epoch seconds", ({ text, expected }) => {
    expect(parseUtcTime(text, "START")).toBe(expected);
  });

  it("should reject an unparsable time", () => {
    expect(() => parseUtcTime("yesterday", "END")).toThrow("cannot parse END");
  });
});

describe(parseSaveEventArgs, () => {
  it("should default to the last hour without upload or filter", () => {
    expect(parseSaveEventArgs([])).toStrictEqual({ help: false, upload: false, keyFilter: "", minutes: 60 });
  });

  it("should read every option and the output path", () => {
    expect(parseSaveEventArgs(["--upload", "--key", "seed", "--minutes", "15", "out.json"])).toStrictEqual({
      help: false,
      upload: true,
      keyFilter: "seed",
      minutes: 15,
      output: "out.json",
    });
  });

  it.each([
    { args: ["--key"], error: "--key needs a value" },
    { args: ["--minutes", "ten"], error: "--minutes must be a number" },
    { args: ["--verbose"], error: "unknown option --verbose" },
  ])("should reject $args", ({ args, error }) => {
    expect(() => parseSaveEventArgs(args)).toThrow(error);
  });

  it("should stop at the help flag", () => {
    expect(parseSaveEventArgs(["-h", "--verbose"]).help).toBe(true);
  });
});

describe(resolveUserPath, () => {
  it("should resolve against the directory pnpm was started in", () => {
    expect(resolveUserPath("events/e.json", { INIT_CWD: "/home/user/repo/sub" })).toBe(
      "/home/user/repo/sub/events/e.json",
    );
  });

  it("should keep an absolute path", () => {
    expect(resolveUserPath("/tmp/e.json", { INIT_CWD: "/home/user" })).toBe("/tmp/e.json");
  });
});
