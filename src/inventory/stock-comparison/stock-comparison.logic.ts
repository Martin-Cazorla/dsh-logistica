// dsh-logistica/src/inventory/stock-comparison/stock-comparison.logic.ts

/**
 * Pure comparison between the stock reported by the other program (a file)
 * and Log Fred's stock summed across all active warehouses.
 */

export interface FileStockRow {
  sku: string;
  description?: string;
  unitsPerBox?: number;
  bultos?: number;
  units?: number;
}

export interface SystemStockRow {
  sku: string;
  name: string;
  unitsPerBox: number;
  bultos: number;
}

export type ComparisonStatus =
  | 'MATCH'
  | 'DIFF'
  | 'UNITS_ONLY'
  | 'ONLY_FILE'
  | 'ONLY_SYSTEM';

export interface ComparisonItem {
  sku: string;
  description: string;
  status: ComparisonStatus;
  file: { bultos: number | null; units: number | null; unitsPerBox: number | null } | null;
  system: { bultos: number; units: number; unitsPerBox: number } | null;
  /** file − system (positive: the file reports more). null if not comparable. */
  diffBultos: number | null;
  diffUnits: number | null;
  /** Units per box loaded differently in each program. */
  unitsPerBoxMismatch: boolean;
  /** Times the code appeared in the file (summed when > 1). */
  fileOccurrences: number;
}

/** Same code regardless of case and spaces ("ab 12" === "AB12"). */
export function comparisonKey(sku: string): string {
  return sku.replace(/\s+/g, '').toUpperCase();
}

interface MergedFileRow {
  sku: string;
  description?: string;
  unitsPerBox?: number;
  bultos?: number;
  units?: number;
  occurrences: number;
}

const addOptional = (a?: number, b?: number) =>
  a === undefined ? b : b === undefined ? a : a + b;

export function mergeFileRows(rows: FileStockRow[]): Map<string, MergedFileRow> {
  const merged = new Map<string, MergedFileRow>();
  for (const row of rows) {
    const key = comparisonKey(row.sku);
    if (!key) continue;
    const current = merged.get(key);
    if (!current) {
      merged.set(key, {
        sku: row.sku.trim(),
        description: row.description?.trim() || undefined,
        unitsPerBox: row.unitsPerBox,
        bultos: row.bultos,
        units: row.units,
        occurrences: 1,
      });
      continue;
    }
    current.occurrences += 1;
    current.bultos = addOptional(current.bultos, row.bultos);
    current.units = addOptional(current.units, row.units);
    current.description ??= row.description?.trim() || undefined;
    current.unitsPerBox ??= row.unitsPerBox;
  }
  return merged;
}

const STATUS_ORDER: Record<ComparisonStatus, number> = {
  DIFF: 0,
  UNITS_ONLY: 1,
  ONLY_FILE: 2,
  ONLY_SYSTEM: 3,
  MATCH: 4,
};

export function compareStock(
  fileRows: FileStockRow[],
  systemRows: SystemStockRow[],
): ComparisonItem[] {
  const file = mergeFileRows(fileRows);
  const system = new Map<string, SystemStockRow>();
  for (const row of systemRows) {
    const key = comparisonKey(row.sku);
    const current = system.get(key);
    // Two products whose codes only differ in case/spaces are added together.
    if (current) current.bultos += row.bultos;
    else system.set(key, { ...row });
  }

  const items: ComparisonItem[] = [];

  for (const [key, f] of file) {
    const s = system.get(key);
    const fileSide = {
      bultos: f.bultos ?? null,
      units: f.units ?? null,
      unitsPerBox: f.unitsPerBox ?? null,
    };
    const fileIsEmpty = !f.bultos && !f.units;

    if (!s || s.bultos <= 0) {
      items.push({
        sku: f.sku,
        description: f.description ?? s?.name ?? '',
        // A code at 0 in the file and absent in Log Fred agrees.
        status: fileIsEmpty ? 'MATCH' : 'ONLY_FILE',
        file: fileSide,
        system: null,
        diffBultos: f.bultos ?? null,
        diffUnits: f.units ?? null,
        unitsPerBoxMismatch: false,
        fileOccurrences: f.occurrences,
      });
      continue;
    }

    const systemSide = {
      bultos: s.bultos,
      units: s.bultos * Math.max(s.unitsPerBox, 1),
      unitsPerBox: s.unitsPerBox,
    };
    const diffBultos = f.bultos === undefined ? null : f.bultos - systemSide.bultos;
    const diffUnits = f.units === undefined ? null : f.units - systemSide.units;
    const unitsPerBoxMismatch =
      f.unitsPerBox !== undefined && f.unitsPerBox !== s.unitsPerBox;

    let status: ComparisonStatus = 'MATCH';
    if (diffBultos !== null && diffBultos !== 0) status = 'DIFF';
    else if (diffUnits !== null && diffUnits !== 0) {
      // Same bultos but different units: almost always units per box.
      status = diffBultos === 0 ? 'UNITS_ONLY' : 'DIFF';
    }

    items.push({
      sku: s.sku,
      description: f.description || s.name,
      status,
      file: fileSide,
      system: systemSide,
      diffBultos,
      diffUnits,
      unitsPerBoxMismatch,
      fileOccurrences: f.occurrences,
    });
  }

  for (const [key, s] of system) {
    if (file.has(key) || s.bultos <= 0) continue;
    const units = s.bultos * Math.max(s.unitsPerBox, 1);
    items.push({
      sku: s.sku,
      description: s.name,
      status: 'ONLY_SYSTEM',
      file: null,
      system: { bultos: s.bultos, units, unitsPerBox: s.unitsPerBox },
      diffBultos: -s.bultos,
      diffUnits: -units,
      unitsPerBoxMismatch: false,
      fileOccurrences: 0,
    });
  }

  return items.sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      a.sku.localeCompare(b.sku, 'es', { numeric: true }),
  );
}

export function summarizeComparison(items: ComparisonItem[]) {
  const count = (s: ComparisonStatus) => items.filter((i) => i.status === s).length;
  return {
    total: items.length,
    match: count('MATCH'),
    diff: count('DIFF'),
    unitsOnly: count('UNITS_ONLY'),
    onlyFile: count('ONLY_FILE'),
    onlySystem: count('ONLY_SYSTEM'),
    unitsPerBoxMismatch: items.filter((i) => i.unitsPerBoxMismatch).length,
    duplicatedInFile: items.filter((i) => i.fileOccurrences > 1).length,
  };
}
