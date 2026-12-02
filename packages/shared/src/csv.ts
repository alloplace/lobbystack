// A table as a CSV file a spreadsheet opens (RFC 4180): cells between commas,
// rows ending in a carriage return and a line feed, and a cell in quotes
// when it holds a comma, a quote, a line break or a space at either end.
//
// The cells of an export are often words other people wrote, such as a
// caller's answer. A spreadsheet takes a cell that starts with =, +, - or @
// for a formula and runs it, so such a text gets an apostrophe in front,
// which a spreadsheet shows as plain text (OWASP, "CSV injection"). A number
// handed over as a number is written as it is: -5 stays a number.
//
// Not every reader splits the file where it was written to be split. A
// spreadsheet set up for semicolons, as Excel is in much of Europe, starts a
// new cell at each semicolon and doesn't see the quotes around a cell that
// isn't first in its row, so a line break inside one starts a new row for it,
// and some start a cell at a tab. A text can't keep such a reader from
// splitting it, so a formula's first character gets its apostrophe after a
// semicolon, a tab or a line break as well.

export type CsvCell = string | number | boolean | null | undefined;

// What a spreadsheet reads as the start of a formula, also after spaces, and a tab or a carriage return, which some skip before one.
const FORMULA_START = /^[\t\r ]*[=+\-@]|^[\t\r]/;
// The same character where another reader could take a cell to start: after a semicolon, a tab or a line break.
const FORMULA_AFTER_BREAK = /([;\t\r\n][\t\r ]*)(?=[=+\-@])/g;
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

/** One cell as it is written: nothing for an empty one, a number or a yes or no as it stands, and a text made safe and quoted where it has to be. */
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  // A NUL character ends the file for some readers.
  const text = value.replace(/\u0000/g, "").replace(FORMULA_AFTER_BREAK, "$1'");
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
