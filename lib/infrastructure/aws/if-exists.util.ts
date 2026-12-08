type ErrorClass = abstract new (...args: never[]) => Error;

export async function ifExists<T>(call: () => Promise<T>, ...notFound: ErrorClass[]): Promise<T | undefined> {
  try {
    return await call();
  } catch (error) {
    if (notFound.some((errorClass) => error instanceof errorClass)) return undefined;
    throw error;
  }
}
