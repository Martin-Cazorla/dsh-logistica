// frontend/src/services/manual-load.service.ts

import api from '@/lib/axios';
import {
  BoxMeasures,
  LocationContents,
  ManualLoadLocation,
  ManualLoadSummary,
  QuickLoadLine,
  QuickLoadResult,
  StoredMeasures,
} from '@/types/manual-load.types';

export const manualLoadService = {
  async resolveLocation(warehouseId: string, code: string): Promise<ManualLoadLocation[]> {
    const response = await api.get<ManualLoadLocation[]>('/manual-load/locations', {
      params: { warehouseId, code },
    });
    return response.data;
  },

  /** null when the code is new. */
  async findProduct(
    sku: string,
  ): Promise<(StoredMeasures & { productId: string; sku: string; name: string; unitsPerBox: number }) | null> {
    const response = await api.get('/manual-load/products', { params: { sku } });
    return response.data || null;
  },

  async getLocationContents(locationId: string): Promise<LocationContents> {
    const response = await api.get<LocationContents>(`/manual-load/locations/${locationId}`);
    return response.data;
  },

  async loadLocation(
    locationId: string,
    clientBatchId: string,
    lines: QuickLoadLine[],
  ): Promise<QuickLoadResult> {
    const response = await api.post<QuickLoadResult>(`/manual-load/locations/${locationId}`, {
      clientBatchId,
      // The local key never leaves the phone.
      items: lines.map(({ key: _key, ...line }) => line),
    });
    return response.data;
  },

  async getSummary(
    warehouseId: string,
    search?: string,
    missingMeasures = false,
  ): Promise<ManualLoadSummary> {
    const response = await api.get<ManualLoadSummary>('/manual-load/summary', {
      params: {
        warehouseId,
        ...(search ? { search } : {}),
        ...(missingMeasures ? { missingMeasures: true } : {}),
      },
    });
    return response.data;
  },

  /** Overwrites only the values sent. */
  async updateProductMeasures(
    productId: string,
    data: BoxMeasures & { unitsPerBox?: number },
  ): Promise<StoredMeasures & { productId: string; sku: string; unitsPerBox: number }> {
    const response = await api.patch(`/manual-load/products/${productId}`, data);
    return response.data;
  },
};
