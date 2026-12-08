import { createRunId } from "./run-transcript.util";

describe(createRunId, () => {
  it("should combine the compact UTC second with the random suffix", () => {
    expect(createRunId(new Date("2026-12-01T06:09:16.789Z"), 17629)).toBe("20261201T060916Z-17629");
  });
});
