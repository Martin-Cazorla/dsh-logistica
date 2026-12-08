// frontend/src/lib/stock-file/read.ts

import { Cell, detectHeader } from './columns';

/**
 * Reads the other program's stock file in the browser (nothing is uploaded):
 * Excel (.xlsx .xlsm .xltx .xltm), CSV and PDF. Heavy libraries are loaded
 * only when a file of that type is opened.
 */

export interface SheetData {
  name: string;
  rows: Cell[][];
}

export interface FileData {
  kind: 'excel' | 'csv' | 'pdf';
  sheets: SheetData[];
}

export const ACCEPTED_EXTENSIONS = ['.xlsx', '.xlsm', '.xltx', '.xltm', '.csv', '.pdf'];
const MAX_BYTES = 25 * 1024 * 1024;

export async function readStockFile(file: File): Promise<FileData> {
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!ACCEPTED_EXTENSIONS.includes(ext)) {
    throw new Error(`Formato no soportado (${ext || 'sin extensión'}). Usá ${ACCEPTED_EXTENSIONS.join(', ')}.`);
  }
  if (file.size > MAX_BYTES) throw new Error('El archivo supera los 25 MB.');

  const buffer = await file.arrayBuffer();
  if (ext === '.csv') return { kind: 'csv', sheets: [{ name: file.name, rows: parseCsv(decodeText(buffer)) }] };
  if (ext === '.pdf') return { kind: 'pdf', sheets: [{ name: file.name, rows: await readPdf(buffer) }] };
  return { kind: 'excel', sheets: await readExcel(buffer) };
}

// ---------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------

type ExcelValue = unknown;

function excelCell(value: ExcelValue): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toLocaleDateString('es-AR');
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>;
    // Formula: use the value Excel calculated; without one there is nothing to read.
    if ('formula' in v || 'sharedFormula' in v || 'result' in v) return 'result' in v ? excelCell(v.result) : null;
    if (Array.isArray(v.richText)) return v.richText.map((r: { text?: string }) => r.text ?? '').join('');
    if ('text' in v) return excelCell(v.text); // hyperlink
    return null; // errors and unknown cell types
  }
  return String(value);
}

async function readExcel(buffer: ArrayBuffer): Promise<SheetData[]> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new Error('No se pudo leer el Excel. Si es un .xls antiguo, guardalo como .xlsx y volvé a intentar.');
  }

  const sheets: SheetData[] = [];
  workbook.eachSheet((sheet) => {
    const rows: Cell[][] = [];
    sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const cells: Cell[] = [];
      // row.values is 1-based.
      const values = row.values as ExcelValue[];
      for (let c = 1; c < values.length; c++) cells.push(excelCell(values[c]));
      rows[rowNumber - 1] = cells;
    });
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    if (rows.some((r) => r.some((c) => c !== null && c !== ''))) sheets.push({ name: sheet.name, rows });
  });
  if (sheets.length === 0) throw new Error('El Excel no tiene hojas con datos.');
  return sheets;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** UTF-8 when valid; otherwise Windows-1252 (Excel "CSV" on Windows). */
function decodeText(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 20).join('\n');
  const counts = [';', ',', '\t', '|'].map((d) => ({ d, n: sample.split(d).length - 1 }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0].n > 0 ? counts[0].d : ',';
}

export function parseCsv(text: string): Cell[][] {
  const delimiter = detectDelimiter(text);
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field || null);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field || null);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field || null);
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// PDF (best effort: text PDFs exported by a program, not scans)
// ---------------------------------------------------------------------------

interface Chunk {
  text: string;
  x0: number;
  x1: number;
}

async function readPdf(buffer: ArrayBuffer): Promise<Cell[][]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // Served from public/ (copied on install by scripts/copy-pdf-worker.mjs):
  // Next 14's webpack cannot bundle the ESM worker.
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  } catch {
    throw new Error('No se pudo abrir el PDF.');
  }

  const lines: Chunk[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = content.items
      .filter((it): it is typeof it & { str: string; transform: number[]; width: number } => 'str' in it)
      .filter((it) => it.str.trim() !== '')
      .map((it) => ({ text: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || 10 }));

    // Same baseline (± a third of the font size) = same line, top to bottom.
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const pageLines: (typeof items)[] = [];
    for (const it of items) {
      const line = pageLines.find((l) => Math.abs(l[0].y - it.y) <= it.h / 3);
      if (line) line.push(it);
      else pageLines.push([it]);
    }

    for (const line of pageLines) {
      line.sort((a, b) => a.x - b.x);
      // Glue pieces separated by less than ~one character into one chunk.
      const chunks: Chunk[] = [];
      for (const it of line) {
        const last = chunks[chunks.length - 1];
        const gap = last ? it.x - last.x1 : Infinity;
        if (last && gap < it.h * 0.6) {
          last.text += (gap > it.h * 0.15 ? ' ' : '') + it.text;
          last.x1 = it.x + it.w;
        } else chunks.push({ text: it.text, x0: it.x, x1: it.x + it.w });
      }
      lines.push(chunks);
    }
  }
  await doc.destroy();

  if (lines.length === 0) {
    throw new Error('El PDF no tiene texto seleccionable (puede ser un escaneo). Exportalo a Excel o CSV.');
  }
  return alignPdfColumns(lines);
}

/**
 * PDF text has no cells: each chunk is assigned to the header column whose
 * horizontal center is closest, so right-aligned numbers still land in their
 * column even if a cell is empty on some row.
 */
function alignPdfColumns(lines: Chunk[][]): Cell[][] {
  const plain = lines.map((l) => l.map((c) => c.text.trim()));
  const { headerRow } = detectHeader(plain);
  if (headerRow === -1) return plain;

  const header = lines[headerRow];
  const centers = header.map((c) => (c.x0 + c.x1) / 2);
  return lines.map((line, index) => {
    if (index === headerRow) return header.map((c) => c.text.trim());
    const row: Cell[] = new Array(header.length).fill(null);
    for (const chunk of line) {
      const center = (chunk.x0 + chunk.x1) / 2;
      let best = 0;
      for (let i = 1; i < centers.length; i++) {
        if (Math.abs(centers[i] - center) < Math.abs(centers[best] - center)) best = i;
      }
      // Two chunks in one column (a long description split in two) are joined.
      row[best] = row[best] ? `${row[best]} ${chunk.text.trim()}` : chunk.text.trim();
    }
    return row;
  });
}

/** Header titles of a row, for the column pickers. */
export function headerTitles(rows: Cell[][], headerRow: number): string[] {
  const width = Math.max(0, ...rows.slice(Math.max(headerRow, 0), headerRow + 50).map((r) => r.length));
  const header = headerRow >= 0 ? rows[headerRow] ?? [] : [];
  return Array.from({ length: width }, (_, i) => String(header[i] ?? '').trim());
}
