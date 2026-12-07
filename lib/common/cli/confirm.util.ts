import { createInterface } from "node:readline/promises";

/** Asks the user to type `expected` exactly. Refuses to run without an interactive terminal. */
export async function confirmByTyping(question: string, expected: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    throw new Error("confirmation requires an interactive terminal");
  }

  const prompt = createInterface({ input: process.stdin, output: process.stdout });

  try {
    return (await prompt.question(question)).trim() === expected;
  } finally {
    prompt.close();
  }
}
