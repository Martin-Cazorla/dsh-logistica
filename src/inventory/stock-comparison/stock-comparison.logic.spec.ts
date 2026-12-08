import {
  compareStock,
  comparisonKey,
  summarizeComparison,
  SystemStockRow,
} from './stock-comparison.logic';

const sys = (sku: string, bultos: number, unitsPerBox = 10): SystemStockRow => ({
  sku,
  name: `Producto ${sku}`,
  unitsPerBox,
  bultos,
});

describe('stock comparison logic', () => {
  it('normalizes codes ignoring case and spaces', () => {
    expect(comparisonKey(' ab 12 ')).toBe('AB12');
  });

  it('marks equal bultos and units as MATCH', () => {
    const [item] = compareStock(
      [{ sku: 'a1', bultos: 5, units: 50, unitsPerBox: 10 }],
      [sys('A1', 5)],
    );
    expect(item).toMatchObject({ status: 'MATCH', diffBultos: 0, diffUnits: 0 });
  });

  it('reports DIFF with file − system differences', () => {
    const [item] = compareStock([{ sku: 'A1', bultos: 3, units: 30 }], [sys('A1', 5)]);
    expect(item).toMatchObject({ status: 'DIFF', diffBultos: -2, diffUnits: -20 });
  });

  it('reports UNITS_ONLY when bultos agree but units do not (units per box)', () => {
    const [item] = compareStock(
      [{ sku: 'A1', bultos: 5, units: 60, unitsPerBox: 12 }],
      [sys('A1', 5, 10)],
    );
    expect(item).toMatchObject({
      status: 'UNITS_ONLY',
      diffBultos: 0,
      diffUnits: 10,
      unitsPerBoxMismatch: true,
    });
  });

  it('compares only the columns the file has', () => {
    const [onlyUnits] = compareStock([{ sku: 'A1', units: 50 }], [sys('A1', 5)]);
    expect(onlyUnits).toMatchObject({ status: 'MATCH', diffBultos: null, diffUnits: 0 });

    const [onlyUnitsDiff] = compareStock([{ sku: 'A1', units: 40 }], [sys('A1', 5)]);
    expect(onlyUnitsDiff.status).toBe('DIFF');
  });

  it('sums repeated codes of the file', () => {
    const [item] = compareStock(
      [
        { sku: 'A1', bultos: 2, units: 20 },
        { sku: 'a1', bultos: 3, units: 30 },
      ],
      [sys('A1', 5)],
    );
    expect(item).toMatchObject({ status: 'MATCH', fileOccurrences: 2 });
    expect(item.file?.bultos).toBe(5);
  });

  it('lists codes only in the file and only in Log Fred', () => {
    const items = compareStock(
      [{ sku: 'NEW', bultos: 4 }, { sku: 'ZERO', bultos: 0, units: 0 }],
      [sys('OLD', 2), sys('EMPTY', 0)],
    );
    const bySku = Object.fromEntries(items.map((i) => [i.sku, i]));

    expect(bySku.NEW).toMatchObject({ status: 'ONLY_FILE', diffBultos: 4, system: null });
    expect(bySku.OLD).toMatchObject({ status: 'ONLY_SYSTEM', diffBultos: -2, diffUnits: -20 });
    // 0 in the file and nothing in Log Fred agree; empty system stock is ignored.
    expect(bySku.ZERO.status).toBe('MATCH');
    expect(bySku.EMPTY).toBeUndefined();
  });

  it('puts differences first and summarizes', () => {
    const items = compareStock(
      [
        { sku: 'OK', bultos: 1 },
        { sku: 'BAD', bultos: 9 },
        { sku: 'NEW', bultos: 1 },
      ],
      [sys('OK', 1), sys('BAD', 1), sys('OLD', 1)],
    );
    expect(items.map((i) => i.status)).toEqual(['DIFF', 'ONLY_FILE', 'ONLY_SYSTEM', 'MATCH']);
    expect(summarizeComparison(items)).toMatchObject({
      total: 4,
      match: 1,
      diff: 1,
      onlyFile: 1,
      onlySystem: 1,
    });
  });
});
