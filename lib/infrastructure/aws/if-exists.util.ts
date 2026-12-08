type ErrorClass = abstract new (...args: never[]) => Error;

/**
 * Runs an AWS call and returns its result, or undefined when it fails with one of the
 * given "not found" errors. Any other error (AccessDenied included) is rethrown.
 */
export async function ifExists<T>(call: () => Promise<T>, ...notFound: ErrorClass[]): Promise<T | undefined> {
  try {
    return await call();
  } catch (error) {
    if (notFound.some((errorClass) => error instanceof errorClass)) return undefined;
    throw error;
  }
}
