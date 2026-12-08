// frontend/src/app/operations/manual-load/page.tsx

'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '@/components/layout/AppShell';
import { inventoryService } from '@/services/inventory.service';
import { manualLoadService } from '@/services/manual-load.service';
import { getApiErrorMessage } from '@/lib/axios';
import {
  BoxMeasures,
  LocationContents,
  ManualLoadLocation,
  ManualLoadSummary,
  ManualLoadSummaryItem,
  QuickLoadLine,
  QuickLoadWarning,
  StoredMeasures,
} from '@/types/manual-load.types';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  LoadingBlock,
  Modal,
  PageHeader,
  StatTile,
  Tabs,
} from '@/components/ui';

type TabKey = 'LOAD' | 'SUMMARY';

const DRAFT_KEY = 'logfred_manual_load_draft';
const WAREHOUSE_KEY = 'logfred_manual_load_warehouse';
const DONE_KEY = 'logfred_manual_load_done';

/** 16px on phones avoids the iOS zoom-on-focus. */
const bigInput =
  'w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-3 text-base text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500';

interface Draft {
  warehouseId: string;
  location: ManualLoadLocation;
  lines: QuickLoadLine[];
  /** Regenerated on every change: a retry of the same lines is idempotent. */
  batchId: string;
}

interface DoneLocation {
  warehouseId: string;
  code: string;
  items: number;
  bultos: number;
  at: string;
}

/** randomUUID needs a secure context; phones on the LAN may use plain http. */
function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    try {
      return crypto.randomUUID();
    } catch {
      // falls through to the manual v4 generator
    }
  }
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Accepts "12,5" or "12.5"; empty means "not loaded". */
function parseDecimal(raw: string): number | undefined | null {
  const t = raw.trim().replace(',', '.');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const decimalOnly = (v: string) => v.replace(/[^\d.,]/g, '');

const MEASURE_FIELDS = [
  { key: 'weightKg', label: 'Peso (kg)' },
  { key: 'lengthCm', label: 'Largo (cm)' },
  { key: 'widthCm', label: 'Ancho (cm)' },
  { key: 'heightCm', label: 'Alto (cm)' },
] as const;

type MeasureKey = (typeof MEASURE_FIELDS)[number]['key'];
type MeasureDraft = Record<MeasureKey, string>;
const EMPTY_MEASURES: MeasureDraft = { weightKg: '', lengthCm: '', widthCm: '', heightCm: '' };

/** Parses the optional inputs; returns an error message for invalid values. */
function readMeasures(draft: MeasureDraft): { values: BoxMeasures; error?: string } {
  const values: BoxMeasures = {};
  for (const { key, label } of MEASURE_FIELDS) {
    const n = parseDecimal(draft[key]);
    if (n === null) return { values, error: `${label}: ingresá un número mayor a 0.` };
    if (n !== undefined) values[key] = n;
  }
  return { values };
}

function describeMeasures(m: BoxMeasures | StoredMeasures): string {
  const parts: string[] = [];
  if (m.weightKg) parts.push(`${m.weightKg} kg`);
  if (m.lengthCm || m.widthCm || m.heightCm) {
    parts.push(`${m.lengthCm ?? '?'}×${m.widthCm ?? '?'}×${m.heightCm ?? '?'} cm`);
  }
  return parts.join(' · ');
}

/** Sweep order A1 → B1 → C1: next letter, same number. */
function suggestNext(code: string): string | null {
  const last = code.split('-').pop() ?? code;
  const m = /^([A-Ya-y])(\d+)$/.exec(last);
  if (!m) return null;
  return `${String.fromCharCode(m[1].toUpperCase().charCodeAt(0) + 1)}${m[2]}`;
}

export default function ManualLoadPage() {
  return (
    <AppShell permissions={['INVENTORY_MODIFY']}>
      <ManualLoadScreen />
    </AppShell>
  );
}

function ManualLoadScreen() {
  const [tab, setTab] = useState<TabKey>('LOAD');
  const [warehouses, setWarehouses] = useState<{ id: string; name: string }[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [done, setDone] = useState<DoneLocation[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const saved = readJson<Draft | null>(DRAFT_KEY, null);
    if (saved) setDraft(saved);
    setDone(readJson<DoneLocation[]>(DONE_KEY, []));

    inventoryService
      .getWarehousesList()
      .then((list) => {
        setWarehouses(list);
        const preferred = saved?.warehouseId ?? localStorage.getItem(WAREHOUSE_KEY);
        const initial = list.find((w) => w.id === preferred) ?? list[0];
        if (initial) setWarehouseId(initial.id);
      })
      .catch((err) => setError(getApiErrorMessage(err, 'No se pudieron cargar los depósitos.')));
  }, []);

  const saveDraft = useCallback((next: Draft | null) => {
    setDraft(next);
    if (next) localStorage.setItem(DRAFT_KEY, JSON.stringify(next));
    else localStorage.removeItem(DRAFT_KEY);
  }, []);

  const addDone = useCallback((entry: DoneLocation) => {
    setDone((prev) => {
      const next = [entry, ...prev].slice(0, 200);
      localStorage.setItem(DONE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const changeWarehouse = (id: string) => {
    setWarehouseId(id);
    localStorage.setItem(WAREHOUSE_KEY, id);
  };

  const warehouseName = warehouses.find((w) => w.id === warehouseId)?.name ?? '';

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Carga manual"
        subtitle="Barré el depósito ubicación por ubicación. Si un código aparece en varias ubicaciones, se suma en el total."
      />

      {error && (
        <Alert kind="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <div className="mb-4">
        <Field label="Depósito">
          <select
            className={bigInput}
            value={warehouseId}
            onChange={(e) => changeWarehouse(e.target.value)}
            disabled={!!draft}
            aria-describedby={draft ? 'warehouse-locked' : undefined}
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </Field>
        {draft && (
          <p id="warehouse-locked" className="mt-1 text-[11px] text-slate-500">
            Confirmá o descartá la ubicación abierta para cambiar de depósito.
          </p>
        )}
      </div>

      <Tabs<TabKey>
        tabs={[
          { key: 'LOAD', label: 'Cargar' },
          { key: 'SUMMARY', label: 'Resumen por código' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'LOAD' && warehouseId && (
        <LoadTab
          warehouseId={warehouseId}
          draft={draft}
          saveDraft={saveDraft}
          done={done.filter((d) => d.warehouseId === warehouseId)}
          onDone={addDone}
        />
      )}
      {tab === 'SUMMARY' && warehouseId && (
        <SummaryTab warehouseId={warehouseId} warehouseName={warehouseName} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// LOAD TAB
// ---------------------------------------------------------------------------

function LoadTab({
  warehouseId,
  draft,
  saveDraft,
  done,
  onDone,
}: {
  warehouseId: string;
  draft: Draft | null;
  saveDraft: (d: Draft | null) => void;
  done: DoneLocation[];
  onDone: (d: DoneLocation) => void;
}) {
  const [locationCode, setLocationCode] = useState('');
  const [candidates, setCandidates] = useState<ManualLoadLocation[]>([]);
  const [resolving, setResolving] = useState(false);
  const [contents, setContents] = useState<LocationContents | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ message: string; warnings: QuickLoadWarning[] } | null>(
    null,
  );

  const locationInput = useRef<HTMLInputElement>(null);
  const activeLocationId = draft?.location.id;

  useEffect(() => {
    if (!activeLocationId) {
      setContents(null);
      return;
    }
    let cancelled = false;
    manualLoadService
      .getLocationContents(activeLocationId)
      .then((c) => !cancelled && setContents(c))
      .catch(() => !cancelled && setContents(null));
    return () => {
      cancelled = true;
    };
  }, [activeLocationId]);

  const openLocation = (location: ManualLoadLocation) => {
    if (location.isBlocked) {
      setError(`La ubicación ${location.code} está bloqueada.`);
      return;
    }
    setCandidates([]);
    setLocationCode('');
    setResult(null);
    saveDraft({ warehouseId, location, lines: [], batchId: newId() });
  };

  const resolve = async (code: string) => {
    const term = code.trim();
    if (!term) return;
    setResolving(true);
    setError(null);
    setCandidates([]);
    try {
      const matches = await manualLoadService.resolveLocation(warehouseId, term);
      if (matches.length === 0) {
        setError(`No existe la ubicación "${term.toUpperCase()}" en este depósito.`);
      } else if (matches.length === 1) {
        openLocation(matches[0]);
      } else {
        setCandidates(matches);
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'No se pudo buscar la ubicación.'));
    } finally {
      setResolving(false);
    }
  };

  const confirm = async () => {
    if (!draft || draft.lines.length === 0) return;
    setSending(true);
    setError(null);
    try {
      const res = await manualLoadService.loadLocation(draft.location.id, draft.batchId, draft.lines);
      const bultos = draft.lines.reduce((acc, l) => acc + l.bultos, 0);
      onDone({
        warehouseId,
        code: draft.location.code,
        items: draft.lines.length,
        bultos,
        at: new Date().toISOString(),
      });
      setResult({
        message: res.alreadyApplied
          ? `La ubicación ${res.locationCode} ya estaba confirmada (no se duplicó).`
          : `Ubicación ${res.locationCode} confirmada: ${draft.lines.length} código(s), ${bultos} bulto(s).`,
        warnings: res.warnings,
      });
      const next = suggestNext(draft.location.code);
      saveDraft(null);
      setLocationCode(next ?? '');
      setTimeout(() => locationInput.current?.focus(), 0);
    } catch (err) {
      setError(
        getApiErrorMessage(
          err,
          'No se pudo confirmar. Los datos quedaron guardados en el celular: reintentá cuando haya señal.',
        ),
      );
    } finally {
      setSending(false);
    }
  };

  const discard = () => {
    if (draft && draft.lines.length > 0 && !window.confirm('¿Descartar los códigos sin confirmar de esta ubicación?')) {
      return;
    }
    saveDraft(null);
  };

  return (
    <div className="space-y-4">
      {error && (
        <Alert kind="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {result && (
        <Alert kind={result.warnings.length ? 'warning' : 'success'} onClose={() => setResult(null)}>
          <p>{result.message}</p>
          {result.warnings.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
              {result.warnings.map((w) => (
                <li key={w.sku}>{w.message}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}

      {!draft ? (
        <Card title="1. Ubicación">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void resolve(locationCode);
            }}
          >
            <label htmlFor="location-code" className="sr-only">
              Código de ubicación
            </label>
            <input
              id="location-code"
              ref={locationInput}
              className={`${bigInput} uppercase`}
              placeholder="Ej: A1"
              value={locationCode}
              onChange={(e) => setLocationCode(e.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              autoFocus
            />
            <Button type="submit" size="lg" loading={resolving} disabled={!locationCode.trim()}>
              Abrir
            </Button>
          </form>

          {candidates.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-sm text-slate-300">Hay varias ubicaciones con ese código. Elegí una:</p>
              <div className="grid gap-2">
                {candidates.map((c) => (
                  <Button key={c.id} variant="secondary" size="lg" onClick={() => openLocation(c)} className="justify-between">
                    <span>{c.code}</span>
                    {c.isBlocked ? <Badge tone="red">Bloqueada</Badge> : <span className="text-xs text-slate-400">{c.aisle}</span>}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Card>
      ) : (
        <LocationEditor
          draft={draft}
          contents={contents}
          onChange={(lines) => saveDraft({ ...draft, lines, batchId: newId() })}
          onConfirm={confirm}
          onDiscard={discard}
          sending={sending}
        />
      )}

      {done.length > 0 && (
        <Card title={`Ubicaciones confirmadas (${done.length})`}>
          <ul className="divide-y divide-slate-700/70 text-sm">
            {done.slice(0, 30).map((d) => (
              <li key={`${d.code}-${d.at}`} className="flex items-center justify-between py-2">
                <span className="font-bold text-white">{d.code}</span>
                <span className="tabular-nums text-slate-400">
                  {d.items} código(s) · {d.bultos} bulto(s)
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function LocationEditor({
  draft,
  contents,
  onChange,
  onConfirm,
  onDiscard,
  sending,
}: {
  draft: Draft;
  contents: LocationContents | null;
  onChange: (lines: QuickLoadLine[]) => void;
  onConfirm: () => void;
  onDiscard: () => void;
  sending: boolean;
}) {
  const [sku, setSku] = useState('');
  const [description, setDescription] = useState('');
  const [bultos, setBultos] = useState('');
  const [unitsPerBox, setUnitsPerBox] = useState('');
  const [measures, setMeasures] = useState<MeasureDraft>(EMPTY_MEASURES);
  const [formError, setFormError] = useState<string | null>(null);
  const skuInput = useRef<HTMLInputElement>(null);

  const knownUnits = useMemo(() => {
    const map = new Map<string, number>();
    contents?.items.forEach((i) => map.set(i.sku.toUpperCase(), i.unitsPerBox));
    draft.lines.forEach((l) => map.set(l.sku, l.unitsPerBox));
    return map;
  }, [contents, draft.lines]);

  const [skuHint, setSkuHint] = useState<string | null>(null);
  const lookupSeq = useRef(0);

  const onSkuBlur = async () => {
    const code = sku.trim().toUpperCase();
    setSkuHint(null);
    if (!code) return;
    const known = knownUnits.get(code);
    if (known) {
      if (!unitsPerBox) setUnitsPerBox(String(known));
      return;
    }
    // Code loaded in another location: reuse its units per box.
    const seq = ++lookupSeq.current;
    try {
      const product = await manualLoadService.findProduct(code);
      if (seq !== lookupSeq.current || !product) return;
      setUnitsPerBox((u) => u || String(product.unitsPerBox));
      setSkuHint(
        `Código existente${product.name !== product.sku ? `: ${product.name}` : ''} · ${product.unitsPerBox} u/bulto${
          product.missingMeasures ? '' : ' · medidas ya cargadas'
        }`,
      );
    } catch {
      // Offline: the operator types the units by hand.
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const code = sku.trim().toUpperCase();
    const b = Number(bultos);
    const u = Number(unitsPerBox);
    if (!code) return setFormError('Ingresá el código.');
    if (!Number.isInteger(b) || b < 1) return setFormError('Los bultos deben ser un número entero mayor a 0.');
    if (!Number.isInteger(u) || u < 1) return setFormError('Las unidades por bulto deben ser un número entero mayor a 0.');
    const parsed = readMeasures(measures);
    if (parsed.error) return setFormError(parsed.error);
    setFormError(null);
    onChange([
      {
        key: newId(),
        sku: code,
        description: description.trim() || undefined,
        bultos: b,
        unitsPerBox: u,
        ...parsed.values,
      },
      ...draft.lines,
    ]);
    setSku('');
    setDescription('');
    setBultos('');
    setUnitsPerBox('');
    setMeasures(EMPTY_MEASURES);
    setSkuHint(null);
    skuInput.current?.focus();
  };

  const totalBultos = draft.lines.reduce((acc, l) => acc + l.bultos, 0);

  return (
    <>
      <Card
        title={`Ubicación ${draft.location.code}`}
        actions={
          <Button variant="ghost" size="sm" onClick={onDiscard}>
            Cambiar
          </Button>
        }
      >
        {contents && contents.items.length > 0 && (
          <Alert kind="info">
            <p className="font-bold">Esta ubicación ya tiene stock cargado. Lo que agregues se suma:</p>
            <ul className="mt-1 text-xs">
              {contents.items.map((i) => (
                <li key={i.productId}>
                  {i.sku} — {i.totalBultos} bulto(s)
                </li>
              ))}
            </ul>
          </Alert>
        )}

        <form onSubmit={add} className="space-y-3" noValidate>
          <Field label="Código">
            <input
              ref={skuInput}
              className={`${bigInput} uppercase`}
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              onBlur={() => void onSkuBlur()}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              autoFocus
            />
          </Field>
          {skuHint && (
            <p className="-mt-1 text-xs text-sky-300" aria-live="polite">
              {skuHint}
            </p>
          )}
          <Field label="Descripción (opcional)">
            <input
              className={bigInput}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              autoComplete="off"
              enterKeyHint="next"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bultos">
              <input
                className={bigInput}
                value={bultos}
                onChange={(e) => setBultos(e.target.value.replace(/\D/g, ''))}
                inputMode="numeric"
                pattern="[0-9]*"
                enterKeyHint="next"
              />
            </Field>
            <Field label="Unid. por bulto">
              <input
                className={bigInput}
                value={unitsPerBox}
                onChange={(e) => setUnitsPerBox(e.target.value.replace(/\D/g, ''))}
                inputMode="numeric"
                pattern="[0-9]*"
                enterKeyHint="done"
              />
            </Field>
          </div>
          <details className="group rounded-lg border border-slate-700 bg-slate-900/60">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-3 text-sm font-bold text-slate-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500">
              Medidas y peso del bulto (opcional)
              <span aria-hidden className="text-slate-500 transition-transform group-open:rotate-180 motion-reduce:transition-none">
                ▾
              </span>
            </summary>
            <div className="grid grid-cols-2 gap-3 px-3 pb-3">
              {MEASURE_FIELDS.map(({ key, label }) => (
                <Field key={key} label={label}>
                  <input
                    className={bigInput}
                    value={measures[key]}
                    onChange={(e) => setMeasures((m) => ({ ...m, [key]: decimalOnly(e.target.value) }))}
                    inputMode="decimal"
                    enterKeyHint="next"
                  />
                </Field>
              ))}
              <p className="col-span-2 text-[11px] text-slate-500">
                Solo completa lo que el código no tenga cargado. Para corregir medidas usá el Resumen.
              </p>
            </div>
          </details>
          {formError && (
            <p role="alert" className="text-sm font-medium text-red-300">
              {formError}
            </p>
          )}
          <Button type="submit" size="lg" variant="secondary" className="w-full">
            + Agregar código
          </Button>
        </form>
      </Card>

      <Card title={`Códigos en esta ubicación (${draft.lines.length})`}>
        {draft.lines.length === 0 ? (
          <EmptyState
            title="Todavía no agregaste códigos"
            description="Agregá todos los códigos que haya en esta ubicación y después confirmá una sola vez."
          />
        ) : (
          <ul className="divide-y divide-slate-700/70">
            {draft.lines.map((l) => (
              <li key={l.key} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-bold text-white">{l.sku}</p>
                  {l.description && <p className="truncate text-xs text-slate-400">{l.description}</p>}
                  {describeMeasures(l) && <p className="truncate text-[11px] text-slate-500">{describeMeasures(l)}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-right text-sm tabular-nums text-slate-200">
                    {l.bultos} × {l.unitsPerBox}u
                    <span className="block text-[11px] text-slate-500">{l.bultos * l.unitsPerBox} u.</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onChange(draft.lines.filter((x) => x.key !== l.key))}
                    className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-700 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500"
                    aria-label={`Quitar ${l.sku}`}
                  >
                    ✕
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="sticky bottom-0 -mx-3 border-t border-slate-800 bg-slate-900/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <Button
          variant="success"
          size="lg"
          className="w-full"
          onClick={onConfirm}
          loading={sending}
          disabled={draft.lines.length === 0}
        >
          Confirmar {draft.location.code} · {totalBultos} bulto(s)
        </Button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// SUMMARY TAB
// ---------------------------------------------------------------------------

function SummaryTab({ warehouseId, warehouseName }: { warehouseId: string; warehouseName: string }) {
  const [search, setSearch] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const [editing, setEditing] = useState<ManualLoadSummaryItem | null>(null);
  const [summary, setSummary] = useState<ManualLoadSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setSummary(await manualLoadService.getSummary(warehouseId, search.trim() || undefined, missingOnly));
    } catch (err) {
      setError(getApiErrorMessage(err, 'No se pudo cargar el resumen.'));
    } finally {
      setLoading(false);
    }
  }, [warehouseId, search, missingOnly]);

  /** Prints exactly what the summary shows (same search and filter). */
  const printSummary = () => {
    const query = new URLSearchParams({ warehouseId });
    if (search.trim()) query.set('search', search.trim());
    if (missingOnly) query.set('missingMeasures', 'true');
    window.open(`/print/stock?${query.toString()}`, '_blank');
  };

  useEffect(() => {
    const t = setTimeout(() => void load(), 300);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <label htmlFor="summary-search" className="sr-only">
          Buscar código o descripción
        </label>
        <input
          id="summary-search"
          className={bigInput}
          placeholder="Buscar código o descripción"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoComplete="off"
        />
        <Button variant="secondary" size="lg" onClick={() => void load()} aria-label="Actualizar resumen">
          ↻
        </Button>
        <Button
          variant="secondary"
          size="lg"
          onClick={printSummary}
          disabled={!summary || summary.items.length === 0}
          aria-label={search.trim() ? `Imprimir stock filtrado por "${search.trim()}"` : 'Imprimir stock'}
        >
          🖨<span className="hidden sm:inline">Imprimir</span>
        </Button>
      </div>

      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-slate-700 bg-slate-900/60 px-3 text-sm text-slate-300">
        <input
          type="checkbox"
          className="h-5 w-5 accent-amber-500"
          checked={missingOnly}
          onChange={(e) => setMissingOnly(e.target.checked)}
        />
        Solo códigos sin medidas o peso
        {summary && !missingOnly && summary.totals.missingMeasures > 0 && (
          <Badge tone="amber">{summary.totals.missingMeasures}</Badge>
        )}
      </label>

      {error && <Alert kind="error">{error}</Alert>}

      {summary && (
        <div className="grid grid-cols-3 gap-2">
          <StatTile label="Códigos" value={summary.totals.products} />
          <StatTile label="Bultos" value={summary.totals.bultos.toLocaleString('es-AR')} />
          <StatTile label="Unidades" value={summary.totals.units.toLocaleString('es-AR')} />
        </div>
      )}

      {loading && !summary ? (
        <LoadingBlock text="Calculando totales..." />
      ) : summary && summary.items.length === 0 ? (
        <EmptyState title="Sin stock" description={`No hay stock cargado en ${warehouseName}.`} />
      ) : (
        <ul className="space-y-2" aria-busy={loading}>
          {summary?.items.map((item) => (
            <li key={item.productId} className="rounded-xl border border-slate-700 bg-slate-800/80 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-bold text-white">{item.sku}</p>
                  {item.name !== item.sku && <p className="truncate text-xs text-slate-400">{item.name}</p>}
                  <p className="mt-1 text-[11px] text-slate-500">
                    {item.missingMeasures ? <Badge tone="amber">Sin medidas completas</Badge> : null}{" "}
                    {describeMeasures(item)}
                  </p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className="text-lg font-extrabold text-amber-300">{item.totalBultos} {item.totalBultos === 1 ? 'bulto' : 'bultos'}</p>
                  <p className="text-xs text-slate-400">
                    {item.totalUnits.toLocaleString('es-AR')} u. ({item.unitsPerBox} u/bulto)
                  </p>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {item.locations.map((l) => (
                  <span
                    key={l.locationId}
                    className="rounded-md border border-slate-600 bg-slate-900 px-2 py-0.5 text-xs tabular-nums text-slate-300"
                  >
                    {l.code}: <span className="font-bold text-white">{l.bultos}</span>
                  </span>
                ))}
                <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setEditing(item)}>
                  Medidas
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <MeasuresModal
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// MEASURES EDIT (filled in later, when there is time)
// ---------------------------------------------------------------------------

const toInput = (v: number | null) => (v ? String(v) : '');

function MeasuresModal({
  item,
  onClose,
  onSaved,
}: {
  item: ManualLoadSummaryItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [unitsPerBox, setUnitsPerBox] = useState(String(item.unitsPerBox));
  const [measures, setMeasures] = useState<MeasureDraft>({
    weightKg: toInput(item.weightKg),
    lengthCm: toInput(item.lengthCm),
    widthCm: toInput(item.widthCm),
    heightCm: toInput(item.heightCm),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useMemo(() => {
    const { values } = readMeasures(measures);
    if (!values.lengthCm || !values.widthCm || !values.heightCm) return null;
    return (values.lengthCm * values.widthCm * values.heightCm) / 1_000_000;
  }, [measures]);

  const save = async () => {
    const u = Number(unitsPerBox);
    if (!Number.isInteger(u) || u < 1) return setError('Las unidades por bulto deben ser un número entero mayor a 0.');
    const { values, error: measuresError } = readMeasures(measures);
    if (measuresError) return setError(measuresError);
    setSaving(true);
    setError(null);
    try {
      await manualLoadService.updateProductMeasures(item.productId, { unitsPerBox: u, ...values });
      onSaved();
    } catch (err) {
      setError(getApiErrorMessage(err, 'No se pudieron guardar las medidas.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={`Medidas de ${item.sku}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            Guardar
          </Button>
        </>
      }
    >
      {error && <Alert kind="error">{error}</Alert>}
      <p className="mb-4 text-sm text-slate-400">
        Medidas de <strong className="text-slate-200">un bulto</strong>. Se aplican al código en todos los depósitos.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Field label="Unidades por bulto">
            <input
              className={bigInput}
              value={unitsPerBox}
              onChange={(e) => setUnitsPerBox(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
            />
          </Field>
        </div>
        {MEASURE_FIELDS.map(({ key, label }) => (
          <Field key={key} label={label}>
            <input
              className={bigInput}
              value={measures[key]}
              onChange={(e) => setMeasures((m) => ({ ...m, [key]: decimalOnly(e.target.value) }))}
              inputMode="decimal"
            />
          </Field>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-400" aria-live="polite">
        {preview !== null
          ? `Volumen por bulto: ${preview.toLocaleString('es-AR', { maximumFractionDigits: 4 })} m³`
          : 'Completá largo, ancho y alto para calcular el volumen.'}
      </p>
    </Modal>
  );
}
