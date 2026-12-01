// A table as a CSV file a spreadsheet opens (RFC 4180): cells between commas,
// rows ending in a carriage return and a line feed, and a cell in quotes
// when it holds a comma, a quote, a line break or a space at either end.
//
// The cells of an export are often words other people wrote, such as a
// caller's answer. A spreadsheet takes a cell that starts with =, +, - or @
// for a formula and runs it, so such a text gets an apostrophe in front,
// which a spreadsheet shows as plain text (OWASP, "CSV injection"). A number
// handed over as a number is written as it is: -5 stays a number.

export type CsvCell = string | number | boolean | null | undefined;

// What a spreadsheet reads as the start of a formula, also after spaces, and a tab or a carriage return, which some skip before one.
const FORMULA_START = /^[\t\r ]*[=+\-@]|^[\t\r]/;
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

/** One cell as it is written: nothing for an empty one, a number or a yes or no as it stands, and a text made safe and quoted where it has to be. */
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  // A NUL character ends the file for some readers.
  const text = value.replace(/\u0000/g, "");
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * The rows as one CSV file's text. It starts with a byte order mark, which
 * tells Excel that the file is UTF-8: without it, an accent or any letter
 * outside Latin-1 opens as two wrong characters there.
 */
export function csvDocument(rows: ReadonlyArray<ReadonlyArray<CsvCell>>): string {
  return `\uFEFF${rows.map((row) => `${row.map(csvCell).join(",")}\r\n`).join("")}`;
}
