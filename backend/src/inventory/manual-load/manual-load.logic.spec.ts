import {
  buildSummary,
  InventoryRowForSummary,
  matchLocations,
  mergeLines,
  planMeasuresFill,
  volumeFromCm,
} from './manual-load.logic';

describe('manual-load logic', () => {
  describe('mergeLines', () => {
    it('sums the same code entered twice in one location (case-insensitive)', () => {
      const merged = mergeLines([
        { sku: 'abc-1 ', bultos: 3, unitsPerBox: 12 },
        { sku: 'XYZ', bultos: 1, unitsPerBox: 6, description: 'Tornillos' },
        { sku: 'ABC-1', bultos: 2, unitsPerBox: 12, description: 'Bulones' },
      ]);

      expect(merged).toEqual([
        { sku: 'ABC-1', bultos: 5, unitsPerBox: 12, description: 'Bulones' },
        { sku: 'XYZ', bultos: 1, unitsPerBox: 6, description: 'Tornillos' },
      ]);
    });
  });

  describe('measures', () => {
    const empty = { weightKg: 0, lengthCm: null, widthCm: null, heightCm: null };

    it('computes the volume of one bulto from cm', () => {
      expect(volumeFromCm(40, 30, 30)).toBe(0.036);
      expect(volumeFromCm(40, 30, undefined)).toBeNull();
    });

    it('keeps the first measures when the same code is merged', () => {
      const [line] = mergeLines([
        { sku: 'A', bultos: 1, unitsPerBox: 1 },
        { sku: 'A', bultos: 1, unitsPerBox: 1, weightKg: 5, lengthCm: 10 },
        { sku: 'A', bultos: 1, unitsPerBox: 1, weightKg: 9 },
      ]);
      expect(line).toMatchObject({ bultos: 3, weightKg: 5, lengthCm: 10 });
    });

    it('fills missing measures and recalculates the volume', () => {
      const { patch, conflicts } = planMeasuresFill(empty, {
        weightKg: 12.5,
        lengthCm: 40,
        widthCm: 30,
        heightCm: 30,
      });
      expect(conflicts).toEqual([]);
      expect(patch).toEqual({
        weightKg: 12.5,
        lengthCm: 40,
        widthCm: 30,
        heightCm: 30,
        volumeM3: 0.036,
      });
    });

    it('never overwrites loaded measures during the quick load', () => {
      const { patch, conflicts } = planMeasuresFill(
        { weightKg: 10, lengthCm: 40, widthCm: null, heightCm: 30 },
        { weightKg: 11, lengthCm: 40, widthCm: 30 },
      );
      expect(patch).toEqual({ widthCm: 30, volumeM3: 0.036 });
      expect(conflicts).toEqual(['kg 11 (se mantuvo 10)']);
    });

    it('does nothing when no measures are sent', () => {
      expect(planMeasuresFill(empty, {})).toEqual({ patch: {}, conflicts: [] });
    });
  });

  describe('matchLocations', () => {
    const locations = [
      { id: '1', code: 'RACK-MURG-A1' },
      { id: '2', code: 'RACK-MURG-A10' },
      { id: '3', code: 'RACK-NORTE-A1' },
      { id: '4', code: 'B60' },
    ];

    it('prefers an exact code', () => {
      expect(matchLocations('b60', locations).map((l) => l.id)).toEqual(['4']);
    });

    it('matches the last segment without confusing A1 with A10', () => {
      expect(matchLocations('a1', locations).map((l) => l.id)).toEqual([
        '1',
        '3',
      ]);
    });

    it('returns nothing for an empty input', () => {
      expect(matchLocations('  ', locations)).toEqual([]);
    });
  });

  describe('buildSummary', () => {
    const row = (
      over: Partial<InventoryRowForSummary>,
    ): InventoryRowForSummary => ({
      productId: 'p1',
      sku: 'ABC-1',
      name: 'Bulones',
      unitsPerBox: 12,
      locationId: 'l-a1',
      locationCode: 'A1',
      quantity: 0,
      ...over,
    });

    it('adds up the same code found in A1 and B60', () => {
      const [item] = buildSummary([
        row({ quantity: 4 }),
        row({ locationId: 'l-b60', locationCode: 'B60', quantity: 6 }),
      ]);

      expect(item.totalBultos).toBe(10);
      expect(item.totalUnits).toBe(120);
      expect(item.locations).toEqual([
        { locationId: 'l-a1', code: 'A1', bultos: 4 },
        { locationId: 'l-b60', code: 'B60', bultos: 6 },
      ]);
    });

    it('merges lots of one location and skips empty rows', () => {
      const result = buildSummary([
        row({ quantity: 2 }),
        row({ quantity: 3 }),
        row({ productId: 'p2', sku: 'ZZ', quantity: 0 }),
      ]);

      expect(result).toHaveLength(1);
      expect(result[0].locations).toEqual([
        { locationId: 'l-a1', code: 'A1', bultos: 5 },
      ]);
    });

    it('sorts locations naturally (A2 before A10)', () => {
      const [item] = buildSummary([
        row({ locationId: 'x', locationCode: 'A10', quantity: 1 }),
        row({ locationId: 'y', locationCode: 'A2', quantity: 1 }),
      ]);
      expect(item.locations.map((l) => l.code)).toEqual(['A2', 'A10']);
    });
  });
});
