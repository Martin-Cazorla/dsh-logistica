// frontend/src/services/stock-comparison.service.ts

import api from '@/lib/axios';
import { ParsedFileRow } from '@/lib/stock-file/columns';

export type ComparisonStatus = 'MATCH' | 'DIFF' | 'UNITS_ONLY' | 'ONLY_FILE' | 'ONLY_SYSTEM';

export interface ComparisonItem {
  sku: string;
  description: string;
  status: ComparisonStatus;
  file: { bultos: number | null; units: number | null; unitsPerBox: number | null } | null;
  system: { bultos: number; units: number; unitsPerBox: number } | null;
  diffBultos: number | null;
  diffUnits: number | null;
  unitsPerBoxMismatch: boolean;
  fileOccurrences: number;
}

export interface ComparisonResult {
  items: ComparisonItem[];
  summary: {
    total: number;
    match: number;
    diff: number;
    unitsOnly: number;
    onlyFile: number;
    onlySystem: number;
    unitsPerBoxMismatch: number;
    duplicatedInFile: number;
  };
}

export const stockComparisonService = {
  async compare(rows: ParsedFileRow[]): Promise<ComparisonResult> {
    const response = await api.post<ComparisonResult>('/stock-comparison', { rows });
    return response.data;
  },
};
