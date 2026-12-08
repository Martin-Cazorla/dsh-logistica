// dsh-logistica/src/inventory/manual-load/manual-load.logic.ts

/**
 * Pure helpers for the quick manual stock load ("Carga manual"). Kept free of
 * Prisma so the consolidation rules can be unit-tested in isolation.
 */

/** Optional per-bulto measures; filled whenever there is time. */
export interface BoxMeasures {
  weightKg?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
}

const MEASURE_KEYS = ['weightKg', 'lengthCm', 'widthCm', 'heightCm'] as const;

export interface QuickLoadLineInput extends BoxMeasures {
  sku: string;
  description?: string;
  bultos: number;
  unitsPerBox: number;
}

export interface MergedLine extends BoxMeasures {
  sku: string;
  description?: string;
  bultos: number;
  unitsPerBox: number;
}

/** Volume of one bulto in m³ when the three sides are known. */
export function volumeFromCm(
  lengthCm?: number | null,
  widthCm?: number | null,
  heightCm?: number | null,
): number | null {
  if (!lengthCm || !widthCm || !heightCm) return null;
  return Number(((lengthCm * widthCm * heightCm) / 1_000_000).toFixed(4));
}

/** Product measures as stored: weight 0 and null sides mean "not loaded". */
export interface StoredMeasures {
  weightKg: number;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
}

export function isMissingMeasures(m: StoredMeasures): boolean {
  return !m.weightKg || !m.lengthCm || !m.widthCm || !m.heightCm;
}

const MEASURE_LABELS: Record<(typeof MEASURE_KEYS)[number], string> = {
  weightKg: 'kg',
  lengthCm: 'largo',
  widthCm: 'ancho',
  heightCm: 'alto',
};

/**
 * During the quick load, measures only FILL what the product is missing; a
 * value that is already loaded is kept and reported as a conflict, so a typo
 * on the phone never overwrites good data. Explicit edits go through the
 * product edit instead. When the three sides end up known, the volume per
 * bulto is recalculated.
 */
export function planMeasuresFill(
  stored: StoredMeasures,
  incoming: BoxMeasures,
): {
  patch: Partial<StoredMeasures> & { volumeM3?: number };
  conflicts: string[];
} {
  const patch: Partial<StoredMeasures> & { volumeM3?: number } = {};
  const conflicts: string[] = [];

  for (const key of MEASURE_KEYS) {
    const value = incoming[key];
    if (value === undefined || value === null) continue;
    const current = stored[key];
    if (!current) {
      patch[key] = value;
    } else if (Number(current) !== value) {
      conflicts.push(`${MEASURE_LABELS[key]} ${value} (se mantuvo ${current})`);
    }
  }

  const volume = volumeFromCm(
    patch.lengthCm ?? stored.lengthCm,
    patch.widthCm ?? stored.widthCm,
    patch.heightCm ?? stored.heightCm,
  );
  const sidePatched =
    patch.lengthCm !== undefined ||
    patch.widthCm !== undefined ||
    patch.heightCm !== undefined;
  if (volume !== null && sidePatched) patch.volumeM3 = volume;

  return { patch, conflicts };
}

/** Normalizes a product code typed on a phone: trims and uppercases. */
export function normalizeSku(raw: string): string {
  return raw.trim().toUpperCase();
}

/**
 * Same code entered twice for the same location is merged into one line
 * (bultos are summed). The first non-empty description, the first
 * units-per-box value and the first value of each measure win.
 */
export function mergeLines(lines: QuickLoadLineInput[]): MergedLine[] {
  const merged = new Map<string, MergedLine>();
  for (const line of lines) {
    const sku = normalizeSku(line.sku);
    const description = line.description?.trim() || undefined;
    const current = merged.get(sku);
    if (current) {
      current.bultos += line.bultos;
      current.description ??= description;
      for (const k of MEASURE_KEYS) current[k] ??= line[k];
    } else {
      const next: MergedLine = {
        sku,
        description,
        bultos: line.bultos,
        unitsPerBox: line.unitsPerBox,
      };
      for (const k of MEASURE_KEYS) {
        if (line[k] !== undefined) next[k] = line[k];
      }
      merged.set(sku, next);
    }
  }
  return [...merged.values()];
}

export interface LocationCandidate {
  id: string;
  code: string;
}

/**
 * Resolves what the operator typed ("A1") against the warehouse location
 * codes. An exact (case-insensitive) match wins; otherwise codes whose last
 * segment equals the input (e.g. "RACK-MURG-A1") are returned so the operator
 * can pick one when there is more than one.
 */
export function matchLocations<T extends LocationCandidate>(
  input: string,
  locations: T[],
): T[] {
  const term = input.trim().toUpperCase();
  if (!term) return [];
  const exact = locations.filter((l) => l.code.toUpperCase() === term);
  if (exact.length > 0) return exact;
  return locations.filter((l) => l.code.toUpperCase().endsWith(`-${term}`));
}

export interface InventoryRowForSummary {
  productId: string;
  sku: string;
  name: string;
  unitsPerBox: number;
  locationId: string;
  locationCode: string;
  quantity: number;
}

export interface SummaryLocation {
  locationId: string;
  code: string;
  bultos: number;
}

export interface SummaryItem {
  productId: string;
  sku: string;
  name: string;
  unitsPerBox: number;
  totalBultos: number;
  totalUnits: number;
  locations: SummaryLocation[];
}

/**
 * Consolidates stock by product across all locations of a warehouse: the same
 * code found in A1 and B60 is reported once with the summed quantity and the
 * breakdown per location. Lots in the same location are added together.
 */
export function buildSummary(rows: InventoryRowForSummary[]): SummaryItem[] {
  const byProduct = new Map<
    string,
    SummaryItem & { byLocation: Map<string, SummaryLocation> }
  >();

  for (const row of rows) {
    if (row.quantity <= 0) continue;
    let item = byProduct.get(row.productId);
    if (!item) {
      item = {
        productId: row.productId,
        sku: row.sku,
        name: row.name,
        unitsPerBox: row.unitsPerBox,
        totalBultos: 0,
        totalUnits: 0,
        locations: [],
        byLocation: new Map(),
      };
      byProduct.set(row.productId, item);
    }
    item.totalBultos += row.quantity;
    const loc = item.byLocation.get(row.locationId);
    if (loc) {
      loc.bultos += row.quantity;
    } else {
      item.byLocation.set(row.locationId, {
        locationId: row.locationId,
        code: row.locationCode,
        bultos: row.quantity,
      });
    }
  }

  return [...byProduct.values()]
    .map(({ byLocation, ...item }) => ({
      ...item,
      totalUnits: item.totalBultos * Math.max(item.unitsPerBox, 1),
      locations: [...byLocation.values()].sort((a, b) =>
        a.code.localeCompare(b.code, 'es', { numeric: true }),
      ),
    }))
    .sort((a, b) => a.sku.localeCompare(b.sku, 'es', { numeric: true }));
}
