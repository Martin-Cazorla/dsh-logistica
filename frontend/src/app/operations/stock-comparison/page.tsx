// frontend/src/app/operations/stock-comparison/page.tsx

'use client';

import React, { useMemo, useRef, useState } from 'react';
import AppShell from '@/components/layout/AppShell';
import { getApiErrorMessage } from '@/lib/axios';
import { formatDateTime, formatNumber } from '@/lib/format';
import { ACCEPTED_EXTENSIONS, FileData, headerTitles, readStockFile } from '@/lib/stock-file/read';
import {
  buildRows,
  BuildResult,
  cellText,
  ColumnMapping,
  columnLetter,
  detectHeader,
  EMPTY_MAPPING,
  Field,
  FIELD_LABELS,
  FIELDS,
} from '@/lib/stock-file/columns';
import {
  ComparisonItem,
  ComparisonResult,
  ComparisonStatus,
  stockComparisonService,
} from '@/services/stock-comparison.service';
import { Alert, Badge, BadgeTone, Button, Card, EmptyState, Field as FormField, PageHeader, StatTile } from '@/components/ui';

const selectClass =
  'w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2.5 text-base text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500 sm:text-sm';

const STATUS_INFO: Record<ComparisonStatus, { label: string; tone: BadgeTone }> = {
  DIFF: { label: 'Diferencia', tone: 'red' },
  UNITS_ONLY: { label: 'Solo unidades', tone: 'amber' },
  ONLY_FILE: { label: 'Solo en archivo', tone: 'purple' },
  ONLY_SYSTEM: { label: 'Solo en Log Fred', tone: 'sky' },
  MATCH: { label: 'Coincide', tone: 'emerald' },
};

type FilterKey = 'DIFFS' | 'ONLY_FILE' | 'ONLY_SYSTEM' | 'MATCH' | 'ALL';

const FILTERS: Array<{ key: FilterKey; label: string; statuses: ComparisonStatus[] }> = [
  { key: 'DIFFS', label: 'Diferencias', statuses: ['DIFF', 'UNITS_ONLY'] },
  { key: 'ONLY_FILE', label: 'Solo en archivo', statuses: ['ONLY_FILE'] },
  { key: 'ONLY_SYSTEM', label: 'Solo en Log Fred', statuses: ['ONLY_SYSTEM'] },
  { key: 'MATCH', label: 'Coinciden', statuses: ['MATCH'] },
  { key: 'ALL', label: 'Todos', statuses: ['DIFF', 'UNITS_ONLY', 'ONLY_FILE', 'ONLY_SYSTEM', 'MATCH'] },
];

export default function StockComparisonPage() {
  return (
    <AppShell permissions={['INVENTORY_MODIFY']}>
      <StockComparisonScreen />
    </AppShell>
  );
}

function StockComparisonScreen() {
  const [fileName, setFileName] = useState('');
  const [data, setData] = useState<FileData | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [headerRow, setHeaderRow] = useState(-1);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_MAPPING);
  const [reading, setReading] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [comparedAt, setComparedAt] = useState<Date | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const rows = data?.sheets[sheetIndex]?.rows ?? [];
  const titles = useMemo(() => headerTitles(rows, headerRow), [rows, headerRow]);
  const built: BuildResult | null = useMemo(
    () => (headerRow >= 0 && mapping.sku !== -1 ? buildRows(rows, headerRow, mapping) : null),
    [rows, headerRow, mapping],
  );

  const applyDetection = (fd: FileData, index: number) => {
    const guess = detectHeader(fd.sheets[index].rows);
    setHeaderRow(guess.headerRow);
    setMapping(guess.mapping);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setError(null);
    setResult(null);
    setData(null);
    try {
      const fd = await readStockFile(file);
      // First sheet where the columns are recognized; otherwise the first one.
      const index = Math.max(
        0,
        fd.sheets.findIndex((s) => detectHeader(s.rows).headerRow !== -1),
      );
      setFileName(file.name);
      setData(fd);
      setSheetIndex(index);
      applyDetection(fd, index);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer el archivo.');
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const compare = async () => {
    if (!built || built.rows.length === 0) return;
    setComparing(true);
    setError(null);
    try {
      setResult(await stockComparisonService.compare(built.rows));
      setComparedAt(new Date());
    } catch (err) {
      setError(getApiErrorMessage(err, 'No se pudo comparar el stock.'));
    } finally {
      setComparing(false);
    }
  };

  const reset = () => {
    setData(null);
    setResult(null);
    setFileName('');
    setError(null);
  };

  const missingQuantity = mapping.bultos === -1 && mapping.units === -1;

  return (
    <div className="mx-auto max-w-6xl">
      {!result && (
        <PageHeader
          title="Comparar stock"
          subtitle="Subí el stock exportado del otro programa y comparalo contra el total de todos los depósitos de Log Fred."
        />
      )}

      {error && (
        <Alert kind="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {!result && (
        <div className="no-print space-y-4">
          <Card title="1. Archivo">
            <label
              htmlFor="stock-file"
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-600 bg-slate-900/60 px-4 py-8 text-center transition-colors hover:border-amber-500 focus-within:border-amber-500 motion-reduce:transition-none"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void onFile(e.dataTransfer.files[0]);
              }}
            >
              <span className="text-3xl" aria-hidden>
                📄
              </span>
              <span className="font-bold text-white">
                {reading ? 'Leyendo archivo…' : fileName ? `Archivo: ${fileName}` : 'Elegí o arrastrá el archivo'}
              </span>
              <span className="text-xs text-slate-400">Excel (.xlsx, .xlsm, .xltx, .xltm), CSV o PDF · se lee en tu equipo</span>
              <input
                id="stock-file"
                ref={inputRef}
                type="file"
                accept={ACCEPTED_EXTENSIONS.join(',')}
                className="sr-only"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
            </label>
            {data?.kind === 'pdf' && (
              <p className="mt-3 text-xs text-amber-300">
                PDF: las columnas se reconstruyen por posición del texto. Revisá la vista previa; si algo no cuadra, exportá a Excel o CSV.
              </p>
            )}
          </Card>

          {data && (
            <Card title="2. Columnas">
              {headerRow === -1 && (
                <Alert kind="warning">
                  No encontré la fila de títulos. Indicá en qué fila están los títulos y qué columna es cada dato.
                </Alert>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                {data.sheets.length > 1 && (
                  <FormField label="Hoja">
                    <select
                      className={selectClass}
                      value={sheetIndex}
                      onChange={(e) => {
                        const i = Number(e.target.value);
                        setSheetIndex(i);
                        applyDetection(data, i);
                      }}
                    >
                      {data.sheets.map((s, i) => (
                        <option key={s.name} value={i}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                )}
                <FormField label="Fila de títulos">
                  <select className={selectClass} value={headerRow} onChange={(e) => setHeaderRow(Number(e.target.value))}>
                    <option value={-1}>Elegir…</option>
                    {rows.slice(0, 40).map((r, i) => (
                      <option key={i} value={i}>
                        Fila {i + 1}: {r.map(cellText).filter(Boolean).slice(0, 4).join(' · ').slice(0, 60) || '(vacía)'}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {FIELDS.map((field) => (
                  <ColumnPicker
                    key={field}
                    field={field}
                    value={mapping[field]}
                    titles={titles}
                    onChange={(col) => setMapping((m) => ({ ...m, [field]: col }))}
                  />
                ))}
              </div>
              {missingQuantity && mapping.sku !== -1 && (
                <p className="mt-2 text-sm text-red-300">Elegí al menos la columna de bultos o la de unidades.</p>
              )}

              {built && !missingQuantity && (
                <Preview built={built} mapping={mapping} />
              )}

              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={reset}>
                  Cambiar archivo
                </Button>
                <Button
                  size="lg"
                  onClick={() => void compare()}
                  loading={comparing}
                  disabled={!built || built.rows.length === 0 || missingQuantity}
                >
                  Comparar {built ? `${formatNumber(built.rows.length)} filas` : ''}
                </Button>
              </div>
            </Card>
          )}
        </div>
      )}

      {result && (
        <Results
          result={result}
          fileName={fileName}
          comparedAt={comparedAt}
          onBack={() => setResult(null)}
          onNewFile={reset}
        />
      )}
    </div>
  );
}

function ColumnPicker({
  field,
  value,
  titles,
  onChange,
}: {
  field: Field;
  value: number;
  titles: string[];
  onChange: (col: number) => void;
}) {
  const required = field === 'sku';
  return (
    <FormField label={`${FIELD_LABELS[field]}${required ? '' : ' (opcional)'}`}>
      <select className={selectClass} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        <option value={-1}>{required ? 'Elegir…' : 'No está en el archivo'}</option>
        {titles.map((t, i) => (
          <option key={i} value={i}>
            {columnLetter(i)}
            {t ? ` · ${t.slice(0, 30)}` : ''}
          </option>
        ))}
      </select>
    </FormField>
  );
}

function Preview({ built, mapping }: { built: BuildResult; mapping: ColumnMapping }) {
  const visible = FIELDS.filter((f) => mapping[f] !== -1);
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">
        Vista previa · {formatNumber(built.rows.length)} filas leídas
        {built.skipped > 0 && ` · ${built.skipped} omitidas (vacías, títulos o totales)`}
      </p>
      <div className="overflow-x-auto rounded-lg border border-slate-700">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-[11px] uppercase text-slate-400">
            <tr>
              {visible.map((f) => (
                <th key={f} scope="col" className="px-3 py-2">
                  {FIELD_LABELS[f]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {built.rows.slice(0, 8).map((r, i) => (
              <tr key={i}>
                {visible.map((f) => (
                  <td key={f} className={`px-3 py-1.5 ${f === 'sku' ? 'font-mono font-bold text-white' : 'text-slate-300'} ${f !== 'sku' && f !== 'description' ? 'text-right tabular-nums' : ''}`}>
                    {typeof r[f] === 'number' ? num(r[f] as number) : r[f] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {built.issues.length > 0 && (
        <Alert kind="warning">
          <p className="font-bold">Valores que no se pudieron leer (esas celdas no se comparan):</p>
          <ul className="mt-1 list-disc pl-4 text-xs">
            {built.issues.slice(0, 8).map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          {built.issues.length > 8 && <p className="mt-1 text-xs">…y {built.issues.length - 8} más.</p>}
        </Alert>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// RESULTS
// ---------------------------------------------------------------------------

function Results({
  result,
  fileName,
  comparedAt,
  onBack,
  onNewFile,
}: {
  result: ComparisonResult;
  fileName: string;
  comparedAt: Date | null;
  onBack: () => void;
  onNewFile: () => void;
}) {
  const [filter, setFilter] = useState<FilterKey>('DIFFS');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const { summary } = result;

  const counts: Record<FilterKey, number> = {
    DIFFS: summary.diff + summary.unitsOnly,
    ONLY_FILE: summary.onlyFile,
    ONLY_SYSTEM: summary.onlySystem,
    MATCH: summary.match,
    ALL: summary.total,
  };

  const visible = useMemo(() => {
    const statuses = FILTERS.find((f) => f.key === filter)!.statuses;
    const term = search.trim().toLowerCase();
    return result.items.filter(
      (i) =>
        statuses.includes(i.status) &&
        (!term || i.sku.toLowerCase().includes(term) || i.description.toLowerCase().includes(term)),
    );
  }, [result.items, filter, search]);

  const filterLabel = FILTERS.find((f) => f.key === filter)!.label;

  const exportExcel = async () => {
    setExporting(true);
    try {
      await exportToExcel(visible, `${filterLabel}${search.trim() ? ` · "${search.trim()}"` : ''}`, fileName);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="print-area space-y-4">
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 10mm; }
          html, body { background: #fff !important; }
          header, aside, .no-print { display: none !important; }
          main { padding: 0 !important; }
          .print-area { color: #000 !important; }
          .print-area table { font-size: 10px; }
          .print-area th, .print-area td { color: #000 !important; border-color: #999 !important; }
          .print-area .print-card { background: #fff !important; border-color: #000 !important; }
          .print-area tr { break-inside: avoid; }
          .print-area thead { display: table-header-group; }
        }
      `}</style>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl print:text-black">
            Comparación de stock
          </h1>
          <p className="mt-1 text-sm text-slate-400 print:text-black">
            {fileName} vs. Log Fred (todos los depósitos)
            {comparedAt && ` · ${formatDateTime(comparedAt)}`}
            <span className="hidden print:inline"> · {filterLabel}{search.trim() && ` · "${search.trim()}"`}</span>
          </p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <Button variant="ghost" onClick={onBack}>
            ← Columnas
          </Button>
          <Button variant="secondary" onClick={onNewFile}>
            Otro archivo
          </Button>
          <Button variant="secondary" onClick={() => void exportExcel()} loading={exporting} disabled={visible.length === 0}>
            Exportar Excel
          </Button>
          <Button onClick={() => window.print()} disabled={visible.length === 0}>
            Imprimir
          </Button>
        </div>
      </div>

      <div className="no-print grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label="Con diferencia" value={formatNumber(summary.diff + summary.unitsOnly)} tone="text-red-300" hint={summary.unitsOnly ? `${summary.unitsOnly} solo en unidades` : undefined} />
        <StatTile label="Solo en archivo" value={formatNumber(summary.onlyFile)} tone="text-purple-300" />
        <StatTile label="Solo en Log Fred" value={formatNumber(summary.onlySystem)} tone="text-sky-300" />
        <StatTile label="Coinciden" value={formatNumber(summary.match)} tone="text-emerald-300" />
      </div>

      {(summary.unitsPerBoxMismatch > 0 || summary.duplicatedInFile > 0) && (
        <div className="no-print">
          <Alert kind="info">
            {summary.unitsPerBoxMismatch > 0 && (
              <p>{summary.unitsPerBoxMismatch} código(s) tienen distinta cantidad de unidades por bulto en cada programa.</p>
            )}
            {summary.duplicatedInFile > 0 && (
              <p>{summary.duplicatedInFile} código(s) aparecen más de una vez en el archivo: se sumaron.</p>
            )}
          </Alert>
        </div>
      )}

      <div className="no-print flex flex-col gap-2 sm:flex-row">
        <div role="tablist" aria-label="Filtrar resultados" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-700 bg-slate-900 p-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500 motion-reduce:transition-none sm:text-sm ${
                filter === f.key ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {f.label} ({formatNumber(counts[f.key])})
            </button>
          ))}
        </div>
        <label htmlFor="cmp-search" className="sr-only">
          Buscar código o descripción
        </label>
        <input
          id="cmp-search"
          className={`${selectClass} sm:max-w-xs`}
          placeholder="Buscar código o descripción"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {visible.length === 0 ? (
        <EmptyState title="Nada para mostrar" description="No hay códigos en este filtro." />
      ) : (
        <div className="print-card overflow-x-auto rounded-xl border border-slate-700 bg-slate-800/80">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-slate-900 text-[11px] uppercase text-slate-400">
              <tr>
                <th scope="col" rowSpan={2} className="px-3 py-2 align-bottom">Código</th>
                <th scope="col" rowSpan={2} className="px-3 py-2 align-bottom">Descripción</th>
                <th scope="colgroup" colSpan={3} className="border-l border-slate-700 px-3 pt-2 text-center">Archivo</th>
                <th scope="colgroup" colSpan={3} className="border-l border-slate-700 px-3 pt-2 text-center">Log Fred</th>
                <th scope="colgroup" colSpan={2} className="border-l border-slate-700 px-3 pt-2 text-center">Diferencia</th>
                <th scope="col" rowSpan={2} className="px-3 py-2 align-bottom">Estado</th>
              </tr>
              <tr>
                {['U/b', 'Bultos', 'Unid.', 'U/b', 'Bultos', 'Unid.', 'Bultos', 'Unid.'].map((h, i) => (
                  <th key={i} scope="col" className={`px-3 pb-2 text-right ${i % 3 === 0 && i < 8 ? 'border-l border-slate-700' : ''} ${i === 6 ? 'border-l border-slate-700' : ''}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/70">
              {visible.slice(0, 2000).map((item) => (
                <ResultRow key={`${item.status}-${item.sku}`} item={item} />
              ))}
            </tbody>
          </table>
          {visible.length > 2000 && (
            <p className="px-3 py-2 text-xs text-slate-400">
              Se muestran 2.000 de {formatNumber(visible.length)}. Usá el buscador o exportá a Excel para ver todo.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Integers without decimals ("100", not "100,000"); up to 3 decimals otherwise. */
const num = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v.toLocaleString('es-AR', { maximumFractionDigits: 3 });

function Diff({ value }: { value: number | null }) {
  if (value === null) return <span className="text-slate-500">—</span>;
  if (value === 0) return <span className="text-slate-500">0</span>;
  return (
    <span className={`font-bold ${value > 0 ? 'text-purple-300' : 'text-red-300'}`}>
      {value > 0 ? '+' : '−'}
      {num(Math.abs(value))}
    </span>
  );
}

function ResultRow({ item }: { item: ComparisonItem }) {
  const info = STATUS_INFO[item.status];
  return (
    <tr className="align-top">
      <td className="px-3 py-2 font-mono font-bold text-white">
        {item.sku}
        {item.fileOccurrences > 1 && <span className="ml-1 font-sans text-[10px] font-normal text-slate-400">(×{item.fileOccurrences})</span>}
      </td>
      <td className="max-w-[16rem] px-3 py-2 text-slate-300">{item.description || '—'}</td>
      <td className={`border-l border-slate-700 px-3 py-2 text-right tabular-nums ${item.unitsPerBoxMismatch ? 'font-bold text-amber-300' : 'text-slate-300'}`}>{num(item.file?.unitsPerBox)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-slate-200">{num(item.file?.bultos)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-slate-200">{num(item.file?.units)}</td>
      <td className={`border-l border-slate-700 px-3 py-2 text-right tabular-nums ${item.unitsPerBoxMismatch ? 'font-bold text-amber-300' : 'text-slate-300'}`}>{num(item.system?.unitsPerBox)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-slate-200">{num(item.system?.bultos)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-slate-200">{num(item.system?.units)}</td>
      <td className="border-l border-slate-700 px-3 py-2 text-right tabular-nums"><Diff value={item.diffBultos} /></td>
      <td className="px-3 py-2 text-right tabular-nums"><Diff value={item.diffUnits} /></td>
      <td className="px-3 py-2"><Badge tone={info.tone}>{info.label}</Badge></td>
    </tr>
  );
}

async function exportToExcel(items: ComparisonItem[], filterLabel: string, fileName: string) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Comparación');
  ws.addRow([`Comparación de stock · ${fileName} vs. Log Fred (todos los depósitos) · ${filterLabel} · ${new Date().toLocaleString('es-AR')}`]);
  ws.addRow([]);
  const header = ws.addRow([
    'Código', 'Descripción', 'Estado',
    'Archivo u/bulto', 'Archivo bultos', 'Archivo unidades',
    'Log Fred u/bulto', 'Log Fred bultos', 'Log Fred unidades',
    'Dif. bultos', 'Dif. unidades',
  ]);
  header.font = { bold: true };
  for (const i of items) {
    ws.addRow([
      i.sku, i.description, STATUS_INFO[i.status].label,
      i.file?.unitsPerBox ?? null, i.file?.bultos ?? null, i.file?.units ?? null,
      i.system?.unitsPerBox ?? null, i.system?.bultos ?? null, i.system?.units ?? null,
      i.diffBultos, i.diffUnits,
    ]);
  }
  ws.columns.forEach((col, idx) => {
    col.width = idx === 1 ? 40 : idx === 0 || idx === 2 ? 18 : 14;
  });
  ws.views = [{ state: 'frozen', ySplit: 3 }];

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `comparacion-stock-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  // Revoking right away can cancel the download in Safari/Firefox.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
