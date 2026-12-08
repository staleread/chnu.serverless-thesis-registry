import { LineRedactor, redactIdentities } from "./redaction.util";

describe(redactIdentities, () => {
  it.each([
    { field: "principalId", line: '{"principalId":"AWS:AIDAEXAMPLE"}', expected: '{"principalId":"REDACTED"}' },
    { field: "sourceIPAddress", line: '"sourceIPAddress": "203.0.113.7"', expected: '"sourceIPAddress": "REDACTED"' },
    { field: "SenderId", line: '"SenderId" : "AROAEXAMPLE:lab"', expected: '"SenderId" : "REDACTED"' },
    {
      field: "a JSON-encoded string",
      line: '"{\\"principalId\\":\\"AWS:X\\"}"',
      expected: '"{\\"principalId\\":\\"REDACTED\\"}"',
    },
  ])("should mask the value of $field", ({ line, expected }) => {
    expect(redactIdentities(line)).toBe(expected);
  });

  it("should mask every occurrence on a line", () => {
    expect(redactIdentities('{"principalId":"a","sourceIPAddress":"b"}')).toBe(
      '{"principalId":"REDACTED","sourceIPAddress":"REDACTED"}',
    );
  });

  it("should leave other fields alone", () => {
    expect(redactIdentities('{"requestId":"r1","key":"incoming/a.json"}')).toBe(
      '{"requestId":"r1","key":"incoming/a.json"}',
    );
  });
});

describe(LineRedactor.prototype.push, () => {
  it("should hold an incomplete line until its newline arrives", () => {
    const redactor = new LineRedactor();

    expect(redactor.push('"principalId": "AWS:SEC')).toBe("");
    expect(redactor.push('RET" done\nnext')).toBe('"principalId": "REDACTED" done\n');
  });
});

describe(LineRedactor.prototype.flush, () => {
  it("should return the redacted rest of an unfinished line", () => {
    const redactor = new LineRedactor();

    redactor.push('"principalId": "AWS:SECRET"');

    expect(redactor.flush()).toBe('"principalId": "REDACTED"');
  });
});
