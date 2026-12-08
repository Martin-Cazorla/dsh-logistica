// frontend/src/types/manual-load.types.ts

export interface ManualLoadLocation {
  id: string;
  code: string;
  aisle?: string;
  isBlocked: boolean;
}

/** Optional per-bulto measures: kg and cm. */
export interface BoxMeasures {
  weightKg?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
}

/** Product measures as stored (0 kg / null sides = not loaded yet). */
export interface StoredMeasures {
  weightKg: number;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  volumeM3: number;
  missingMeasures: boolean;
}

/** Line typed on the phone, pending until the location is confirmed. */
export interface QuickLoadLine extends BoxMeasures {
  /** Local id, only used to remove a line before confirming. */
  key: string;
  sku: string;
  description?: string;
  bultos: number;
  unitsPerBox: number;
}

export interface QuickLoadWarning {
  sku: string;
  message: string;
}

export interface QuickLoadResult {
  locationCode: string;
  alreadyApplied: boolean;
  loadedItems: number;
  warnings: QuickLoadWarning[];
}

export interface ManualLoadSummaryItem extends StoredMeasures {
  productId: string;
  sku: string;
  name: string;
  unitsPerBox: number;
  totalBultos: number;
  totalUnits: number;
  locations: Array<{ locationId: string; code: string; bultos: number }>;
}

export interface LocationContents {
  location: { id: string; code: string; warehouseId: string; isBlocked: boolean };
  items: Array<Omit<ManualLoadSummaryItem, 'locations'>>;
}

export interface ManualLoadSummary {
  items: ManualLoadSummaryItem[];
  totals: { products: number; bultos: number; units: number; missingMeasures: number };
}
