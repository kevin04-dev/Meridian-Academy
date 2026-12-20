import { round2 } from "./http.js";

/**
 * Export helpers. CSV is universally useful; XLSX is emitted as a SpreadsheetML
 * 2003 workbook, which Excel and LibreOffice open natively without any third
 * party library being installed.
 */

export function toCsv(
  rows: Record<string, unknown>[],
  columns?: string[],
): string {
  if (!rows.length) return columns ? `${columns.join(",")}\n` : "";
  const headers = columns ?? Object.keys(rows[0]);
  const escape = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s =
      typeof v === "object"
        ? JSON.stringify(v)
        : v instanceof Date
          ? v.toISOString()
          : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    headers.join(","),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(",")),
  ].join("\n");
}

function xmlEscape(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return (
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;")
      // Strip control characters that are illegal in XML.
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
  );
}

/** Minimal SpreadsheetML workbook with a single worksheet. */
export function toXlsx(
  rows: Record<string, unknown>[],
  sheetName = "Report",
): Buffer {
  const headers = rows.length ? Object.keys(rows[0]) : [];
  const cell = (value: unknown) => {
    const isNumber = typeof value === "number" && Number.isFinite(value);
    return `<Cell><Data ss:Type="${isNumber ? "Number" : "String"}">${xmlEscape(value)}</Data></Cell>`;
  };

  const headerRow = `<Row>${headers
    .map(
      (h) =>
        `<Cell ss:StyleID="header"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`,
    )
    .join("")}</Row>`;
  const bodyRows = rows
    .map((r) => `<Row>${headers.map((h) => cell(r[h])).join("")}</Row>`)
    .join("\n");

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#174C3C" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="${xmlEscape(sheetName).slice(0, 30) || "Report"}">
  <Table>
   ${headerRow}
   ${bodyRows}
  </Table>
 </Worksheet>
</Workbook>`;

  return Buffer.from(xml, "utf8");
}

/** Standard file headers for an export response. */
export function setExportHeaders(
  res: { setHeader: (k: string, v: string) => void },
  type: string,
  format: "csv" | "xlsx",
) {
  const date = new Date().toISOString().slice(0, 10);
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${type}-${date}.csv"`,
    );
  } else {
    res.setHeader("Content-Type", "application/vnd.ms-excel");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${type}-${date}.xls"`,
    );
  }
}

export { round2 };
