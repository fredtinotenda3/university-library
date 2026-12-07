import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/csv";
import { forgotPasswordSchema, resetPasswordSchema } from "@/lib/validations";

describe("parseCsv", () => {
  it("parses simple rows with LF, CRLF and a final newline", () => {
    expect(parseCsv("a,b\n1,2\r\n3,4\n")).toEqual([["a", "b"], ["1", "2"], ["3", "4"]]);
  });
  it("handles quotes, commas and line breaks inside quotes, and doubled quotes", () => {
    expect(parseCsv('name,note\n"Moyo, T","said ""hi""\nthere"\n')).toEqual([["name", "note"], ["Moyo, T", 'said "hi"\nthere']]);
  });
  it("strips a BOM, skips blank lines and keeps empty fields", () => {
    expect(parseCsv("﻿a,b,c\n\n1,,3\n   \n")).toEqual([["a", "b", "c"], ["1", "", "3"]]);
  });
  it("reads a last line without a newline", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("throws on an unterminated quote", () => {
    expect(() => parseCsv('a,b\n"1,2\n')).toThrow(/never closed/);
  });
  it("returns nothing for an empty file", () => {
    expect(parseCsv("")).toEqual([]);
    expect(parseCsv("\n\n")).toEqual([]);
  });
});

describe("password schemas", () => {
  const token = "a".repeat(43);
  it("normalises the e-mail", () => {
    expect(forgotPasswordSchema.parse({ email: "  A@B.CO " }).email).toBe("a@b.co");
    expect(forgotPasswordSchema.safeParse({ email: "nope" }).success).toBe(false);
  });
  it("needs a well-formed token, a long enough password and a matching confirmation", () => {
    expect(resetPasswordSchema.safeParse({ token, password: "long-enough", confirm: "long-enough" }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ token: "short", password: "long-enough", confirm: "long-enough" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token, password: "short", confirm: "short" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token, password: "long-enough", confirm: "different!" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token, password: "x".repeat(73), confirm: "x".repeat(73) }).success).toBe(false);
  });
});

import { safeCell, toCsv } from "@/lib/csv";

describe("toCsv", () => {
  it("writes CRLF rows with a BOM and quotes what needs it", () => {
    expect(toCsv([["a", "b,c"], ['say "hi"', "x\ny"]])).toBe('﻿a,"b,c"\r\n"say ""hi""","x\ny"\r\n');
  });
  it("neutralises spreadsheet formulas but leaves numbers and negatives alone", () => {
    for (const bad of ["=1+1", "+cmd", "@SUM(A1)", "-2+3", "\tx", "\rx", "-HYPERLINK(1)"]) expect(safeCell(bad)).toBe(`'${bad}`);
    for (const ok of ["-5.00", "12.50", "-.5", "Name", "", "a=b"]) expect(safeCell(ok)).toBe(ok);
    expect(safeCell(null)).toBe("");
    expect(safeCell(7)).toBe("7");
  });
  it("round-trips through the reader", () => {
    const rows = [["h1", "h2"], ["Moyo, T", 'q"uote'], ["=bad", "plain"]];
    expect(parseCsv(toCsv(rows))).toEqual([["h1", "h2"], ["Moyo, T", 'q"uote'], ["'=bad", "plain"]]);
  });
});
