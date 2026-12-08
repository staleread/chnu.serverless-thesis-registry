import { ifExists } from "./if-exists.util";

class NotFoundError extends Error {}
class AccessDeniedError extends Error {}

describe(ifExists, () => {
  it("should return the result of a successful call", async () => {
    await expect(ifExists(async () => ({ ok: true }), NotFoundError)).resolves.toStrictEqual({ ok: true });
  });

  it("should return undefined for a listed not-found error", async () => {
    await expect(
      ifExists(async () => {
        throw new NotFoundError();
      }, NotFoundError),
    ).resolves.toBeUndefined();
  });

  it("should rethrow any other error", async () => {
    await expect(
      ifExists(async () => {
        throw new AccessDeniedError("denied");
      }, NotFoundError),
    ).rejects.toThrow(AccessDeniedError);
  });
});
