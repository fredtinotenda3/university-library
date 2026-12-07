/**
 * Small RFC 4180 CSV reader: quoted fields, doubled quotes, commas and line breaks inside quotes,
 * CRLF / LF / CR line ends, optional UTF-8 BOM. Blank lines are skipped. Throws on an unterminated quote.
 */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let sawAny = false;

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
    sawAny = false;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === "") {
      quoted = true;
      sawAny = true;
    } else if (ch === ",") {
      endField();
      sawAny = true;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else {
      field += ch;
      sawAny = true;
    }
  }
  if (quoted) throw new Error("The file has a quote that is never closed.");
  if (sawAny || field !== "") endRow();
  return rows;
}

/**
 * Neutralises spreadsheet formula injection: a cell that would be read as a formula (starts with = + @ tab or CR, or a minus
 * that is not a plain negative number) is prefixed with an apostrophe so Excel and Sheets show it as text.
 */
export function safeCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/^[=+@\t\r]/.test(s) || /^-(?![\d.]+$)/.test(s)) return `'${s}`;
  return s;
}

/** RFC 4180 writer. CRLF line ends and a BOM so Excel opens UTF-8 names correctly. Every cell passes through `safeCell`. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = safeCell(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
