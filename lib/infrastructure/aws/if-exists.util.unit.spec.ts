import { describe, expect, it } from "vitest";
import { ifExists } from "./if-exists.util";

class NotFoundError extends Error {}
class AccessDeniedError extends Error {}

describe("ifExists", () => {
  it("returns the result of a successful call", async () => {
    expect(await ifExists(async () => ({ ok: true }), NotFoundError)).toStrictEqual({ ok: true });
  });

  it("returns undefined for a listed not-found error", async () => {
    expect(
      await ifExists(async () => {
        throw new NotFoundError();
      }, NotFoundError),
    ).toBe(undefined);
  });

  it("rethrows any other error", async () => {
    await expect(
      ifExists(async () => {
        throw new AccessDeniedError("denied");
      }, NotFoundError),
    ).rejects.toThrow(AccessDeniedError);
  });
});
