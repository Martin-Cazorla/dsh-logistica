// frontend/src/lib/stock-file/columns.ts

/**
 * Column detection and value parsing for the other program's stock file. We
 * don't know the exact layout yet: we only know it has code, description,
 * units per bulto, total bultos and total units, in some order. The header row
 * is searched among the first rows and every column is guessed from its
 * title; the user can correct any guess on screen.
 */

export type Cell = string | number | null;

export const FIELDS = ['sku', 'description', 'unitsPerBox', 'bultos', 'units'] as const;
export type Field = (typeof FIELDS)[number];

export const FIELD_LABELS: Record<Field, string> = {
  sku: 'Código',
  description: 'Descripción',
  unitsPerBox: 'Unid. por bulto',
  bultos: 'Bultos totales',
  units: 'Unidades totales',
};

/** Column index per field; -1 = not present in the file. */
export type ColumnMapping = Record<Field, number>;

export const EMPTY_MAPPING: ColumnMapping = {
  sku: -1,
  description: -1,
  unitsPerBox: -1,
  bultos: -1,
  units: -1,
};

export function normalizeHeader(value: Cell): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const PER_BOX = /\b(x|por|p)\s*(bulto|bultos|bto|btos|caja|cajas|cja|bult)\b|\b(uxb|upb|uxc|ub|u b|contenido|pack|presentacion|unidades bulto|unid bulto)\b/;

/** How strongly a header title suggests each field (0 = not at all). */
export function scoreHeader(raw: Cell): Record<Field, number> {
  const h = normalizeHeader(raw);
  const score: Record<Field, number> = { sku: 0, description: 0, unitsPerBox: 0, bultos: 0, units: 0 };
  if (!h || /^\d+([ .,]\d+)*$/.test(h)) return score;

  // "unidades por bulto" mentions both units and bultos: check it first.
  if (PER_BOX.test(h)) {
    score.unitsPerBox = 5;
    return score;
  }
  if (/\b(cod|codigo|codigos|sku|cod art|codart|cod prod|codigo articulo|codigo producto)\b/.test(h)) score.sku = 5;
  else if (/\b(ref|referencia|item|art|nro art)\b/.test(h)) score.sku = 3;
  else if (/^articulo$/.test(h)) score.sku = 2;

  if (/\b(descripcion|desc|detalle|nombre|denominacion)\b/.test(h)) score.description = 5;
  else if (/\b(producto|articulo)\b/.test(h)) score.description = 2;

  if (/\b(bultos|bulto|btos|bto|cajas|caja|bult)\b/.test(h)) score.bultos = 5;

  if (/\b(unidades|unidad|unid|uds|un)\b/.test(h)) score.units = 5;
  else if (/\b(stock|existencia|existencias|cantidad|cant|saldo)\b/.test(h)) score.units = 2;

  // "Total bultos" / "Bultos totales" is bultos even if it also says cantidad.
  if (score.bultos && score.units === 2) score.units = 0;
  return score;
}

/** Best one-to-one assignment of fields to the cells of a row. */
function assignRow(row: Cell[]): { mapping: ColumnMapping; score: number } {
  const candidates: Array<{ field: Field; col: number; score: number }> = [];
  row.forEach((cell, col) => {
    const s = scoreHeader(cell);
    for (const field of FIELDS) if (s[field] > 0) candidates.push({ field, col, score: s[field] });
  });
  candidates.sort((a, b) => b.score - a.score || a.col - b.col);

  const mapping: ColumnMapping = { ...EMPTY_MAPPING };
  const usedCols = new Set<number>();
  let score = 0;
  for (const c of candidates) {
    if (mapping[c.field] !== -1 || usedCols.has(c.col)) continue;
    mapping[c.field] = c.col;
    usedCols.add(c.col);
    score += c.score;
  }
  return { mapping, score };
}

export interface HeaderGuess {
  /** Index of the header row; -1 when none was found. */
  headerRow: number;
  mapping: ColumnMapping;
}

/** Looks for the header among the first rows (reports often have a title block). */
export function detectHeader(rows: Cell[][], scanRows = 30): HeaderGuess {
  let best: HeaderGuess & { score: number } = { headerRow: -1, mapping: { ...EMPTY_MAPPING }, score: 0 };
  rows.slice(0, scanRows).forEach((row, index) => {
    const { mapping, score } = assignRow(row);
    const usable = mapping.sku !== -1 && (mapping.bultos !== -1 || mapping.units !== -1);
    if (usable && score > best.score) best = { headerRow: index, mapping, score };
  });
  return { headerRow: best.headerRow, mapping: best.mapping };
}

/**
 * Parses numbers as the other program may write them: 1.234,5 (es-AR),
 * 1,234.5, 1234, "12 bultos", (15) or 15- for negatives. Returns null when the
 * cell has no number and NaN when it has something unreadable.
 */
export function parseQuantity(value: Cell): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  let s = value.trim();
  if (!s || s === '-') return null;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/-$/.test(s)) {
    negative = true;
    s = s.slice(0, -1);
  }
  s = s.replace(/[^\d.,-]/g, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!s || !/\d/.test(s)) return NaN;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot !== -1 && lastComma !== -1) {
    // The last separator is the decimal one.
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma !== -1) {
    // es-AR: comma is decimal, unless it is clearly thousands (1,234,567).
    s = /^\d{1,3}(,\d{3}){2,}$/.test(s) ? s.replace(/,/g, '') : s.replace(/,/g, '.');
  } else if (lastDot !== -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    // 1.234 / 12.345.678 are thousands in es-AR.
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return negative ? -n : n;
}

export function cellText(value: Cell): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'number' ? String(value) : value.trim();
}

export interface ParsedFileRow {
  sku: string;
  description?: string;
  unitsPerBox?: number;
  bultos?: number;
  units?: number;
}

export interface BuildResult {
  rows: ParsedFileRow[];
  /** Human-readable problems: "Fila 12: bultos «abc» no es un número". */
  issues: string[];
  skipped: number;
}

const FOOTER = /^(total|totales|subtotal|sub total|total general)\b/;

export function buildRows(rows: Cell[][], headerRow: number, mapping: ColumnMapping): BuildResult {
  const out: ParsedFileRow[] = [];
  const issues: string[] = [];
  let skipped = 0;

  for (let i = headerRow + 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const sku = cellText(row[mapping.sku] ?? null);
    if (!sku || FOOTER.test(normalizeHeader(sku))) {
      skipped += 1;
      continue;
    }
    // A repeated header (multi-page reports) is not a product.
    if (normalizeHeader(sku) === normalizeHeader(rows[headerRow]?.[mapping.sku] ?? '')) {
      skipped += 1;
      continue;
    }

    const item: ParsedFileRow = { sku: sku.slice(0, 100) };
    if (mapping.description !== -1) {
      const d = cellText(row[mapping.description] ?? null);
      if (d) item.description = d.slice(0, 300);
    }

    let broken = false;
    for (const field of ['unitsPerBox', 'bultos', 'units'] as const) {
      if (mapping[field] === -1) continue;
      const raw = row[mapping[field]] ?? null;
      const n = parseQuantity(raw);
      if (n === null) continue;
      if (Number.isNaN(n)) {
        broken = true;
        if (issues.length < 50) {
          issues.push(`Fila ${i + 1}: ${FIELD_LABELS[field].toLowerCase()} «${cellText(raw)}» no es un número.`);
        }
        continue;
      }
      if (field === 'unitsPerBox') {
        if (Number.isInteger(n) && n >= 0) item.unitsPerBox = n;
        else if (issues.length < 50) issues.push(`Fila ${i + 1}: unid. por bulto «${cellText(raw)}» no es un entero.`);
      } else {
        item[field] = Math.round(n * 1000) / 1000;
      }
    }

    if (item.bultos === undefined && item.units === undefined && !broken && !item.description) {
      skipped += 1;
      continue;
    }
    out.push(item);
  }
  return { rows: out, issues, skipped };
}

/** "A", "B", … "AA" for the column pickers. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
