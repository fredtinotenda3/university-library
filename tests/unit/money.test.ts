import { describe, expect, it } from "vitest";
import { formatMoney, parseMoney } from "@/lib/money";
import { billClassSchema, paymentSchema } from "@/lib/validations";
import { summarise } from "@/modules/fees/service";

describe("parseMoney", () => {
  it.each([["12", 1200], ["12.5", 1250], ["12.05", 1205], ["0.01", 1], ["1,250.00", 125000], [" 99.99 ", 9999], ["0.10", 10]])("parses %j", (s, cents) => {
    expect(parseMoney(s)).toBe(cents);
  });
  it.each(["", "0", "0.00", "-5", "1.234", "abc", "1e3", "12.", ".5", "99999999", "1 000"])("rejects %j", (s) => {
    expect(parseMoney(s)).toBeNull();
  });
  it("never suffers floating point drift", () => {
    expect(parseMoney("19.99")).toBe(1999);
    expect(parseMoney("0.29")).toBe(29);
    expect(parseMoney("1.15")).toBe(115);
  });
});

describe("formatMoney", () => {
  it("formats with thousands separators and two decimals", () => {
    expect(formatMoney(5, "USD")).toBe("USD 0.05");
    expect(formatMoney(125000, "ZWG")).toBe("ZWG 1,250.00");
    expect(formatMoney(-2550, "USD")).toBe("-USD 25.50");
    expect(formatMoney(0, "USD")).toBe("USD 0.00");
  });
});

describe("fee schemas", () => {
  const cls = "6f1b0f62-5d1a-4d5e-9d63-884b658caf77";
  it("turns the typed amount into cents and treats a blank due date as none", () => {
    const r = billClassSchema.parse({ classId: cls, title: "Term 1 tuition", currency: "USD", amount: "150.50", dueDate: "" });
    expect(r.amount).toBe(15050);
    expect(r.dueDate).toBeUndefined();
  });
  it("rejects a bad amount, currency, method and date", () => {
    expect(billClassSchema.safeParse({ classId: cls, title: "Fees", currency: "EUR", amount: "10" }).success).toBe(false);
    expect(billClassSchema.safeParse({ classId: cls, title: "Fees", currency: "USD", amount: "0" }).success).toBe(false);
    expect(paymentSchema.safeParse({ membershipId: cls, currency: "USD", amount: "5", method: "CHEQUE", receivedOn: "2026-01-01" }).success).toBe(false);
    expect(paymentSchema.safeParse({ membershipId: cls, currency: "USD", amount: "5", method: "CASH", receivedOn: "2026-02-30" }).success).toBe(false);
  });
});

describe("summarise", () => {
  it("keeps currencies separate, ignores voided rows and shows credit as negative", () => {
    const b = summarise(
      [{ currency: "USD", amountCents: 10000, voided: false }, { currency: "USD", amountCents: 5000, voided: true }, { currency: "ZWG", amountCents: 2000, voided: false }],
      [{ currency: "USD", amountCents: 12000, voided: false }, { currency: "ZWG", amountCents: 500, voided: true }],
    );
    expect(b).toEqual([
      { currency: "USD", charged: 10000, paid: 12000, balance: -2000 },
      { currency: "ZWG", charged: 2000, paid: 0, balance: 2000 },
    ]);
  });
});
