/**
 * Minimal PDF 1.4 writer.
 *
 * Produces valid multi-page PDFs with text, tables and rules using only the
 * built-in Helvetica fonts — so no native dependency, no font files and no
 * external service. Enough for report cards, transcripts and receipts.
 */

export type PdfBlock =
  | { type: "header"; title: string; subtitle?: string; lines?: string[] }
  | { type: "meta"; items: [string, string][] }
  | {
      type: "table";
      columns: string[];
      rows: string[][];
      columnWidths?: number[];
    }
  | { type: "summary"; items: [string, string][] }
  | { type: "text"; title: string; body: string }
  | { type: "signatures"; lines: string[] }
  | { type: "footer"; text: string };

// A4 portrait in points.
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 46;
const CONTENT_W = PAGE_W - MARGIN * 2;

const BRAND = "0.09 0.30 0.24"; // #174C3C
const INK = "0.10 0.10 0.10";
const MUTED = "0.42 0.47 0.52";
const LINE = "0.89 0.91 0.90";
const BAND = "0.92 0.95 0.93";

interface Cursor {
  pages: string[][];
  current: string[];
  y: number;
}

function esc(text: string): string {
  return (
    String(text ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/\(/g, "\\(")
      .replace(/\)/g, "\\)")
      // Keep the output pure ASCII so byte offsets stay exact in the file.
      .normalize("NFKD")
      .replace(/[^\x20-\x7E]/g, "?")
  );
}

/** Approximate text width for Helvetica at the given size. */
function textWidth(text: string, size: number, bold = false) {
  // Average glyph width for Helvetica ≈ 0.52em, bold ≈ 0.56em.
  return text.length * size * (bold ? 0.56 : 0.52);
}

function wrap(
  text: string,
  size: number,
  maxWidth: number,
  bold = false,
): string[] {
  const words = String(text).split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (textWidth(candidate, size, bold) <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function clip(text: string, size: number, width: number, bold = false) {
  let s = String(text ?? "");
  if (textWidth(s, size, bold) <= width) return s;
  while (s.length > 1 && textWidth(`${s}…`, size, bold) > width)
    s = s.slice(0, -1);
  return `${s}…`;
}

/** Builds the content stream for all blocks, paginating as needed. */
function buildPages(blocks: PdfBlock[]): string[][] {
  const cursor: Cursor = { pages: [], current: [], y: PAGE_H - MARGIN };

  const newPage = () => {
    if (cursor.current.length) cursor.pages.push(cursor.current);
    cursor.current = [];
    cursor.y = PAGE_H - MARGIN;
  };
  const ensure = (height: number) => {
    if (cursor.y - height < MARGIN) newPage();
  };

  const text = (
    value: string,
    x: number,
    y: number,
    size: number,
    opts: {
      bold?: boolean;
      color?: string;
      align?: "left" | "right" | "center";
    } = {},
  ) => {
    const font = opts.bold ? "/F2" : "/F1";
    const width = textWidth(value, size, opts.bold);
    let tx = x;
    if (opts.align === "right") tx = x - width;
    if (opts.align === "center") tx = x + (CONTENT_W - width) / 2;
    cursor.current.push(
      `BT ${opts.color ?? INK} rg ${font} ${size} Tf ${tx.toFixed(2)} ${y.toFixed(2)} Td (${esc(value)}) Tj ET`,
    );
  };

  const rule = (y: number, color = LINE, width = CONTENT_W, x = MARGIN) => {
    cursor.current.push(
      `${color} RG 0.7 w ${x.toFixed(2)} ${y.toFixed(2)} m ${(x + width).toFixed(2)} ${y.toFixed(2)} l S`,
    );
  };

  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    cursor.current.push(
      `${color} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`,
    );
  };

  for (const block of blocks) {
    switch (block.type) {
      case "header": {
        ensure(110);
        // Brand band.
        rect(MARGIN, cursor.y - 62, CONTENT_W, 62, BRAND);
        text(block.title, MARGIN + CONTENT_W / 2, cursor.y - 26, 17, {
          bold: true,
          color: "1 1 1",
          align: "center",
        });
        if (block.subtitle) {
          text(block.subtitle, MARGIN + CONTENT_W / 2, cursor.y - 41, 9, {
            color: "0.85 0.88 0.86",
            align: "center",
          });
        }
        let y = cursor.y - 62 - 14;
        for (const line of block.lines ?? []) {
          for (const w of wrap(line, 8.5, CONTENT_W)) {
            text(w, MARGIN + CONTENT_W / 2, y, 8.5, {
              color: MUTED,
              align: "center",
            });
            y -= 11;
          }
        }
        cursor.y = y - 6;
        break;
      }

      case "meta": {
        const rowH = 15;
        const perCol = Math.ceil(block.items.length / 2);
        const colW = CONTENT_W / 2;
        for (let i = 0; i < perCol; i++) {
          ensure(rowH);
          const y = cursor.y - 11;
          for (let c = 0; c < 2; c++) {
            const item = block.items[i + c * perCol];
            if (!item) continue;
            const x = MARGIN + c * colW;
            text(`${item[0]}:`, x, y, 8.5, { bold: true, color: MUTED });
            text(clip(item[1], 8.5, colW - 90), x + 88, y, 8.5, {});
          }
          rule(y - 4, LINE, colW - 10, MARGIN);
          rule(y - 4, LINE, colW - 10, MARGIN + colW);
          cursor.y -= rowH;
        }
        cursor.y -= 6;
        break;
      }

      case "summary": {
        const n = Math.max(1, block.items.length);
        const boxW = CONTENT_W / n;
        ensure(48);
        let x = MARGIN;
        for (const [label, value] of block.items) {
          rect(x, cursor.y - 42, boxW - 6, 42, BAND);
          text(label.toUpperCase(), x + 8, cursor.y - 16, 7, {
            color: MUTED,
            bold: true,
          });
          text(clip(value, 14, boxW - 16, true), x + 8, cursor.y - 33, 14, {
            bold: true,
            color: BRAND,
          });
          x += boxW;
        }
        cursor.y -= 54;
        break;
      }

      case "table": {
        const widths =
          block.columnWidths &&
          block.columnWidths.length === block.columns.length
            ? block.columnWidths.map((w) => w * CONTENT_W)
            : block.columns.map(() => CONTENT_W / block.columns.length);

        const headerH = 18;
        ensure(headerH + 20);
        // Header row.
        rect(MARGIN, cursor.y - headerH, CONTENT_W, headerH, BRAND);
        let x = MARGIN;
        block.columns.forEach((col, i) => {
          text(clip(col, 8.5, widths[i] - 8, true), x + 4, cursor.y - 12, 8.5, {
            bold: true,
            color: "1 1 1",
          });
          x += widths[i];
        });
        cursor.y -= headerH;

        const rowH = 16;
        block.rows.forEach((row, rowIndex) => {
          ensure(rowH);
          if (rowIndex % 2 === 1)
            rect(MARGIN, cursor.y - rowH, CONTENT_W, rowH, BAND);
          x = MARGIN;
          row.forEach((cell, i) => {
            text(
              clip(cell ?? "", 8.5, widths[i] - 8),
              x + 4,
              cursor.y - 11,
              8.5,
              {},
            );
            x += widths[i];
          });
          cursor.y -= rowH;
          rule(cursor.y, LINE);
        });
        cursor.y -= 8;
        break;
      }

      case "text": {
        ensure(40);
        if (block.title) {
          text(block.title, MARGIN, cursor.y - 11, 10, {
            bold: true,
            color: BRAND,
          });
          cursor.y -= 16;
        }
        for (const para of String(block.body ?? "").split("\n")) {
          for (const line of wrap(para, 9, CONTENT_W)) {
            ensure(13);
            text(line, MARGIN, cursor.y - 10, 9, { color: INK });
            cursor.y -= 12;
          }
        }
        cursor.y -= 4;
        break;
      }

      case "signatures": {
        ensure(56);
        cursor.y -= 34;
        const gap = CONTENT_W / block.lines.length;
        block.lines.forEach((label, i) => {
          const x = MARGIN + i * gap;
          rule(cursor.y, MUTED, gap - 30, x);
          text(label, x, cursor.y - 12, 8.5, { color: MUTED });
        });
        cursor.y -= 26;
        break;
      }

      case "footer": {
        ensure(20);
        rule(cursor.y, LINE);
        text(block.text, MARGIN + CONTENT_W / 2, cursor.y - 12, 7, {
          color: MUTED,
          align: "center",
        });
        cursor.y -= 18;
        break;
      }
    }
  }

  if (cursor.current.length) cursor.pages.push(cursor.current);
  if (!cursor.pages.length) cursor.pages.push([]);
  return cursor.pages;
}

/** Renders the blocks to a complete PDF document. */
export function renderPdf(blocks: PdfBlock[]): Buffer {
  const pages = buildPages(blocks);
  const objects: string[] = [];
  const pageObjIds: number[] = [];

  // Object numbering: 1 catalogue, 2 pages, 3 F1, 4 F2, then per page (page, content).
  let next = 5;
  const contentIds: number[] = [];
  for (const _page of pages) {
    pageObjIds.push(next++);
    contentIds.push(next++);
  }

  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(
    `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  );
  objects.push(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  );
  objects.push(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  );

  pages.forEach((stream, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentIds[i]} 0 R >>`,
    );
    const body = stream.join("\n");
    objects.push(
      `<< /Length ${Buffer.byteLength(body, "latin1")} >>\nstream\n${body}\nendstream`,
    );
  });

  // The binary comment marks the file as containing binary data. It must be
  // written as raw bytes — as a JS string it would be UTF-8 encoded and the
  // byte offsets in the xref table would no longer match.
  let out = "%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n";
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    // All content is ASCII by construction, so a character offset is a byte offset.
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });

  const xrefOffset = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    out += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  out +=
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ` +
    `/Info << /Producer (Meridian Academy) /Title (Meridian Academy Report) >> >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(out, "latin1");
}
