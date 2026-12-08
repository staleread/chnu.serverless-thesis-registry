// Also matches inside JSON-encoded strings, where the quotes are escaped.
const IDENTITY_VALUE = /((principalId|sourceIPAddress|SenderId)\\*"\s*:\s*\\*")[^"\\\n]*/g;

export function redactIdentities(text: string): string {
  return text.replace(IDENTITY_VALUE, "$1REDACTED");
}

/** Redacts whole lines only, so that a value split across two writes is still masked. */
export class LineRedactor {
  private pending = "";

  push(chunk: string): string {
    const text = this.pending + chunk;
    const end = text.lastIndexOf("\n") + 1;

    this.pending = text.slice(end);

    return redactIdentities(text.slice(0, end));
  }

  flush(): string {
    const rest = this.pending;

    this.pending = "";

    return redactIdentities(rest);
  }
}
