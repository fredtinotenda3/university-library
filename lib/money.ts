/** Money is handled as integer minor units (cents). Never use floating point for amounts. */
export const CURRENCY_LABEL = { USD: "US dollar (USD)", ZWG: "Zimbabwe Gold (ZWG)" } as const;
export type Currency = keyof typeof CURRENCY_LABEL;

const AMOUNT = /^\d{1,7}(\.\d{1,2})?$/;

/** "12.5" -> 1250. Returns null for anything that is not a positive amount with at most 2 decimals. */
export function parseMoney(text: string): number | null {
  const s = text.trim().replace(/,/g, "");
  if (!AMOUNT.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

/** 1250 -> "USD 12.50"; negatives (credit) keep their sign. */
export function formatMoney(cents: number, currency: string): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${currency} ${whole}.${String(abs % 100).padStart(2, "0")}`;
}
