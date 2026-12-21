import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { adminApi, errorMessage } from '@/services/api';
import { WEEKDAY_NAMES, formatShortDate, todayAR, addDaysISO } from '@/domain/time';
import type { DateException, ExceptionType, TimeRange, WeeklyRule } from '@/domain/types';
import { Field, inputCls } from '@/components/ui';
import { Card, PageHeader, selectCls, useToast } from './common';

const ORDER = [1, 2, 3, 4, 5, 6, 0]; // semana desde el lunes

export default function Availability() {
  const q = useQuery({ queryKey: ['admin-availability'], queryFn: adminApi.availability });
  return (
    <div className="space-y-8">
      <PageHeader title="Disponibilidad" />
      {q.isLoading && <div aria-busy="true" className="h-10 animate-pulse rounded bg-line" />}
      {q.isError && <p role="alert" className="text-alert">No pudimos cargar la disponibilidad.</p>}
      {q.data && <><Weekly initial={q.data.rules} /><Exceptions items={q.data.exceptions} /></>}
    </div>
  );
}

function Weekly({ initial }: { initial: WeeklyRule[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [rules, setRules] = useState(initial);
  const save = useMutation({
    mutationFn: () => adminApi.saveAvailability(rules),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin-availability'] }); toast({ kind: 'ok', text: 'Horarios guardados. Ya se reflejan en la web.' }); },
    onError: (e) => toast({ kind: 'error', text: errorMessage(e) }),
  });
  const patch = (wd: number, p: Partial<WeeklyRule>) => setRules(rules.map((r) => (r.weekday === wd ? { ...r, ...p } : r)));
  const anyOn = rules.some((r) => r.enabled);
  return (
    <section aria-labelledby="h-week">
      <h2 id="h-week" className="mb-1 text-2xl">Horario semanal</h2>
      <p className="mb-4 text-muted">Activá los días en que atendés y definí las franjas. Las pausas se descuentan dentro de cada franja.</p>
      {!anyOn && <p role="status" className="mb-4 rounded-card border border-ochre-line bg-ochre-soft p-3">Ningún día está activo: por ahora nadie puede reservar turnos.</p>}
      <div className="space-y-3">
        {ORDER.map((wd) => {
          const r = rules.find((x) => x.weekday === wd)!;
          return (
            <Card key={wd}>
              <label className="flex items-center gap-3 text-lg font-medium"><input type="checkbox" className="h-5 w-5" checked={r.enabled} onChange={(e) => patch(wd, { enabled: e.target.checked, ranges: e.target.checked && r.ranges.length === 0 ? [{ start: '09:00', end: '13:00' }] : r.ranges })} />{WEEKDAY_NAMES[wd]}</label>
              {r.enabled && (
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  <RangeList title="Franjas de atención" ranges={r.ranges} onChange={(ranges) => patch(wd, { ranges })} />
                  <RangeList title="Pausas" ranges={r.breaks} onChange={(breaks) => patch(wd, { breaks })} addLabel="Agregar pausa" />
                </div>
              )}
            </Card>
          );
        })}
      </div>
      <button className="btn-primary mt-4" onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? 'Guardando…' : 'Guardar horario semanal'}</button>
    </section>
  );
}

function RangeList({ title, ranges, onChange, addLabel = 'Agregar franja' }: { title: string; ranges: TimeRange[]; onChange: (r: TimeRange[]) => void; addLabel?: string }) {
  const set = (i: number, p: Partial<TimeRange>) => onChange(ranges.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <fieldset>
      <legend className="mb-1 font-medium">{title}</legend>
      {ranges.length === 0 && <p className="text-sm text-muted">Ninguna.</p>}
      <ul className="space-y-2">
        {ranges.map((r, i) => (
          <li key={i} className="flex items-center gap-2">
            <input aria-label={`${title}: desde`} type="time" className={`${inputCls} !w-auto`} value={r.start} onChange={(e) => set(i, { start: e.target.value })} />
            <span aria-hidden>a</span>
            <input aria-label={`${title}: hasta`} type="time" className={`${inputCls} !w-auto`} value={r.end} onChange={(e) => set(i, { end: e.target.value })} />
            <button type="button" className="btn-quiet !min-h-[44px] !px-3" aria-label={`Quitar ${title.toLowerCase()} ${i + 1}`} onClick={() => onChange(ranges.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" aria-hidden /></button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn-quiet mt-2 !min-h-[40px]" onClick={() => onChange([...ranges, { start: '09:00', end: '10:00' }])}><Plus className="mr-1 h-4 w-4" aria-hidden />{addLabel}</button>
    </fieldset>
  );
}

const TYPE_LABEL: Record<ExceptionType, string> = { closed: 'Licencia o día cerrado', special_hours: 'Horario especial', blocked: 'Bloqueo de horario' };

/** Cantidad de días del período, ambos extremos incluidos. */
const spanDays = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;

const periodText = (x: { date: string; endDate: string }) => {
  if (x.endDate === x.date) return formatShortDate(x.date);
  return `del ${formatShortDate(x.date)} al ${formatShortDate(x.endDate)} · ${spanDays(x.date, x.endDate)} días`;
};

function Exceptions({ items }: { items: DateException[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const blank = { date: todayAR(), endDate: todayAR(), type: 'closed' as ExceptionType, ranges: [{ start: '09:00', end: '13:00' }] as TimeRange[], reason: '', publicReason: false };
  const [f, setF] = useState(blank);
  const [wholeDay, setWholeDay] = useState(true);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-availability'] });
  const invalid = f.endDate < f.date;
  const save = useMutation({
    mutationFn: () => adminApi.saveException({ ...f, ranges: f.type === 'closed' || (f.type === 'blocked' && wholeDay) ? [] : f.ranges }),
    onSuccess: (r) => {
      void refresh(); setF(blank);
      toast(r.affectedAppointments > 0
        ? { kind: 'error', text: `Guardado. Atención: hay ${r.affectedAppointments} turno(s) ya reservados en ese período. Revisalos en la Agenda.` }
        : { kind: 'ok', text: 'Guardado. Ya se refleja en la web.' });
    },
    onError: (e) => toast({ kind: 'error', text: errorMessage(e) }),
  });
  const del = useMutation({ mutationFn: (id: string) => adminApi.deleteException(id), onSuccess: () => { void refresh(); toast({ kind: 'ok', text: 'Eliminado.' }); }, onError: (e) => toast({ kind: 'error', text: errorMessage(e) }) });
  // Se muestran los períodos que todavía no terminaron (incluye una licencia en curso).
  const upcoming = items.filter((x) => (x.endDate || x.date) >= todayAR()).map((x) => ({ ...x, endDate: x.endDate || x.date })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const needsRanges = f.type === 'special_hours' || (f.type === 'blocked' && !wholeDay);
  return (
    <section aria-labelledby="h-exc">
      <h2 id="h-exc" className="mb-1 text-3xl">Licencias, feriados y bloqueos</h2>
      <p className="mb-4 text-muted">Cargá un período completo con una sola licencia: elegí el primer y el último día. Para un solo día, dejá la misma fecha en las dos.</p>
      <Card>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (!invalid) save.mutate(); }}>
          <Field label="Tipo" htmlFor="x-type">
            <select id="x-type" className={`${selectCls} w-full`} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ExceptionType })}>
              {(Object.keys(TYPE_LABEL) as ExceptionType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </select>
          </Field>
          <Field label="Motivo (interno)" htmlFor="x-reason"><input id="x-reason" className={inputCls} maxLength={200} placeholder="Ej.: vacaciones" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
          <Field label="Desde (primer día)" htmlFor="x-date">
            <input id="x-date" type="date" required className={inputCls} value={f.date} min={todayAR()} onChange={(e) => { const date = e.target.value; setF({ ...f, date, endDate: f.endDate < date ? date : f.endDate }); }} />
          </Field>
          <Field label="Hasta (último día, inclusive)" htmlFor="x-end" error={invalid ? 'El último día no puede ser anterior al primero.' : undefined}>
            <input id="x-end" type="date" required className={inputCls} value={f.endDate} min={f.date} max={addDaysISO(f.date, 365)} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
          </Field>
          {!invalid && f.endDate > f.date && <p className="rounded-xl bg-sage-soft px-4 py-3 font-medium text-sage-deep sm:col-span-2" role="status">Va a abarcar {spanDays(f.date, f.endDate)} días: del {formatShortDate(f.date)} al {formatShortDate(f.endDate)}.</p>}
          {f.type === 'blocked' && <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" className="h-5 w-5" checked={wholeDay} onChange={(e) => setWholeDay(e.target.checked)} />Bloquear todo el día</label>}
          {needsRanges && <div className="sm:col-span-2"><RangeList title={f.type === 'special_hours' ? 'Franjas de esos días' : 'Horas bloqueadas'} ranges={f.ranges} onChange={(ranges) => setF({ ...f, ranges })} /></div>}
          <div className="sm:col-span-2"><button className="btn-primary" disabled={save.isPending || invalid}>{save.isPending ? 'Guardando…' : 'Agregar'}</button></div>
        </form>
      </Card>
      <ul className="mt-4 space-y-2">
        {upcoming.length === 0 && <li className="text-muted">No hay licencias ni bloqueos próximos.</li>}
        {upcoming.map((x) => (
          <li key={x.exceptionId} className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line/70 bg-surface p-4 shadow-paper">
            <span>
              <strong className="font-semibold">{TYPE_LABEL[x.type]}</strong> · {periodText(x)}
              {x.ranges.length > 0 && ` (${x.ranges.map((r) => `${r.start}–${r.end}`).join(', ')})`}
              {x.type === 'blocked' && x.ranges.length === 0 && ' (todo el día)'}
              {x.date <= todayAR() && x.endDate >= todayAR() && <span className="ml-2 rounded-full bg-ochre-soft px-2.5 py-0.5 text-sm font-semibold text-ochre">En curso</span>}
              {x.reason && <span className="text-muted"> · {x.reason}</span>}
            </span>
            <button className="btn-quiet !min-h-[40px]" onClick={() => del.mutate(x.exceptionId)} disabled={del.isPending} aria-label={`Eliminar ${periodText(x)}`}><Trash2 className="mr-1 h-4 w-4" aria-hidden />Eliminar</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
