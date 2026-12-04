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
