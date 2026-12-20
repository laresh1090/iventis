/**
 * Reading and writing CSV files (RFC 4180), with the quirks real files have:
 *
 *   - a byte-order mark at the start (Excel's "CSV UTF-8" adds one);
 *   - ";" or tab instead of "," (Excel in many countries uses ";");
 *   - quoted cells containing commas, quotes ("") and line breaks;
 *   - Windows (\r\n), Unix (\n) and old Mac (\r) line endings.
 *
 * Writing protects against "CSV injection": a cell that starts with = + - @
 * would run as a formula when the file is opened in a spreadsheet, so such
 * cells get a leading apostrophe (the spreadsheet then shows them as text).
 */

export type Delimiter = "," | ";" | "\t";

/** Picks the delimiter that appears most often in the first line (outside quotes). */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch in counts) counts[ch as Delimiter]++;
  }
  const [best, count] = (Object.entries(counts) as [Delimiter, number][]).sort((a, b) => b[1] - a[1])[0]!;
  return count > 0 ? best : ",";
}

/** Splits CSV text into rows of cells. Rows that are completely empty are dropped. */
export function parseCsv(input: string, delimiter: Delimiter = detectDelimiter(input.replace(/^\uFEFF/, ""))): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'; // "" inside quotes is one quote
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === delimiter) {
      endCell();
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

/** One cell, quoted when needed and made safe to open in a spreadsheet. */
function formatCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n;\t]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/**
 * Rows → CSV text with \r\n line endings and a byte-order mark, so Excel
 * opens names like "Adébáyọ̀" correctly.
 */
export function toCsv(rows: unknown[][]): string {
  return "\uFEFF" + rows.map((r) => r.map(formatCell).join(",")).join("\r\n") + "\r\n";
}
