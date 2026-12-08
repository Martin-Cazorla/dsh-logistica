// frontend/src/app/print/stock/page.tsx

'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import ProtectedRoute from '@/components/ProtectedRoute';
import { manualLoadService } from '@/services/manual-load.service';
import { inventoryService } from '@/services/inventory.service';
import { getApiErrorMessage } from '@/lib/axios';
import { formatDateTime, formatNumber } from '@/lib/format';
import { ManualLoadSummary } from '@/types/manual-load.types';

/**
 * Stock total por código de un depósito (A4), con el detalle por ubicación.
 * Respeta el mismo filtro que el Resumen de Carga manual:
 * /print/stock?warehouseId=…&search=…&missingMeasures=true
 */
export default function StockPrintPage() {
  return (
    <ProtectedRoute requiredPermissions={['INVENTORY_MODIFY']}>
      <Suspense fallback={<p className="p-8 text-slate-500">Cargando…</p>}>
        <StockSheet />
      </Suspense>
    </ProtectedRoute>
  );
}

function StockSheet() {
  const params = useSearchParams();
  const warehouseId = params.get('warehouseId') ?? '';
  const search = params.get('search')?.trim() || undefined;
  const missingMeasures = params.get('missingMeasures') === 'true';

  const [summary, setSummary] = useState<ManualLoadSummary | null>(null);
  const [warehouseName, setWarehouseName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [printedAt] = useState(() => new Date());

  useEffect(() => {
    if (!warehouseId) {
      setError('Falta indicar el depósito.');
      return;
    }
    Promise.all([
      manualLoadService.getSummary(warehouseId, search, missingMeasures),
      inventoryService.getWarehousesList(),
    ])
      .then(([s, warehouses]) => {
        const name = warehouses.find((w) => w.id === warehouseId)?.name ?? '';
        setSummary(s);
        setWarehouseName(name);
        document.title = `Stock ${name}${search ? ` - ${search}` : ''}`;
      })
      .catch((err) => setError(getApiErrorMessage(err, 'No se pudo cargar el stock.')));
  }, [warehouseId, search, missingMeasures]);

  if (error) return <p className="p-8 text-red-700">{error}</p>;
  if (!summary) return <p className="p-8 text-slate-500">Cargando stock…</p>;

  const filters = [
    search ? `Búsqueda: "${search}"` : null,
    missingMeasures ? 'Solo códigos sin medidas o peso' : null,
  ].filter(Boolean);

  return (
    <div className="print-root mx-auto min-h-screen max-w-[210mm] bg-white p-8 text-[12px] leading-snug text-black">
      <style>{`
        @page { size: A4; margin: 12mm; }
        @media print {
          html, body { background: #fff !important; }
          .no-print { display: none !important; }
          .print-root { padding: 0 !important; max-width: none !important; }
          .print-table thead { display: table-header-group; }
          .print-table tr { break-inside: avoid; }
        }
      `}</style>

      <div className="no-print mb-6 flex justify-end gap-2">
        <button
          className="rounded border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900"
          onClick={() => window.close()}
        >
          Cerrar
        </button>
        <button
          className="rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          onClick={() => window.print()}
        >
          Imprimir
        </button>
      </div>

      <header className="mb-4 border-b-2 border-black pb-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest">Log Fred · Stock por código</p>
            <h1 className="mt-1 text-2xl font-black">Depósito {warehouseName}</h1>
            {filters.length > 0 && <p className="mt-1 text-[11px] font-semibold">{filters.join(' · ')}</p>}
          </div>
          <div className="text-right text-[11px]">
            <p>Impreso: {formatDateTime(printedAt)}</p>
            <p>{summary.totals.products} código(s)</p>
          </div>
        </div>
      </header>

      {summary.items.length === 0 ? (
        <p className="py-8 text-center text-sm">No hay stock que coincida con el filtro.</p>
      ) : (
        <table className="print-table w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-black text-left text-[11px] uppercase">
              <th className="py-1.5 pr-2">Código</th>
              <th className="py-1.5 pr-2">Descripción</th>
              <th className="py-1.5 pr-2">Ubicaciones (bultos)</th>
              <th className="py-1.5 pr-2 text-right">U/bulto</th>
              <th className="py-1.5 pr-2 text-right">Bultos</th>
              <th className="py-1.5 text-right">Unidades</th>
            </tr>
          </thead>
          <tbody>
            {summary.items.map((item) => (
              <tr key={item.productId} className="border-b border-slate-300 align-top">
                <td className="py-1.5 pr-2 font-mono font-bold">{item.sku}</td>
                <td className="py-1.5 pr-2">{item.name !== item.sku ? item.name : '—'}</td>
                <td className="py-1.5 pr-2 font-mono text-[11px]">
                  {item.locations.map((l) => `${l.code}: ${l.bultos}`).join(' · ')}
                </td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{item.unitsPerBox}</td>
                <td className="py-1.5 pr-2 text-right font-bold tabular-nums">{formatNumber(item.totalBultos)}</td>
                <td className="py-1.5 text-right tabular-nums">{formatNumber(item.totalUnits)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-black font-black">
              <td colSpan={4} className="py-2 pr-2 text-right uppercase">
                Total
              </td>
              <td className="py-2 pr-2 text-right tabular-nums">{formatNumber(summary.totals.bultos)}</td>
              <td className="py-2 text-right tabular-nums">{formatNumber(summary.totals.units)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </div>
  );
}
