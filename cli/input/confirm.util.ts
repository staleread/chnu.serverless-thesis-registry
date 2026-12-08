import { createInterface } from "node:readline/promises";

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
