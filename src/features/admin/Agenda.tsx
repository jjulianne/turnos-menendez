import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Plus, RotateCcw } from 'lucide-react';
import { adminApi, errorMessage } from '@/services/api';
import { addDaysISO, formatLongDate, todayAR } from '@/domain/time';
import { APPOINTMENT_STATUSES, type AppointmentStatus } from '@/domain/types';
import { STATUS_LABEL } from '@/domain/status';
import { Field, inputCls } from '@/components/ui';
import AppointmentCard from './AppointmentCard';
import { Card, PageHeader, selectCls, useToast } from './common';

/** Por defecto solo se ve lo que hay que atender: pendientes y confirmados. */
const DEFAULT_STATUSES: AppointmentStatus[] = ['pending', 'confirmed'];
type Source = '' | 'public' | 'admin';

export default function Agenda() {
  const today = todayAR();
  const qc = useQueryClient();
  const toast = useToast();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDaysISO(today, 30));
  const [statuses, setStatuses] = useState<AppointmentStatus[]>(DEFAULT_STATUSES);
  const [q, setQ] = useState('');
  const [source, setSource] = useState<Source>('');
  const [serviceId, setServiceId] = useState('');
  const [coverageId, setCoverageId] = useState('');
  const [archived, setArchived] = useState(false);
  const [adding, setAdding] = useState(false);

  // Se traen todos los estados y se filtra acá: así los contadores de cada filtro son reales.
  const list = useQuery({ queryKey: ['admin-appts', from, to, q, archived], queryFn: () => adminApi.appointments({ from, to, q, includeArchived: archived }) });
  const all = list.data?.appointments ?? [];

  const counts = useMemo(() => {
    const c = Object.fromEntries(APPOINTMENT_STATUSES.map((s) => [s, 0])) as Record<AppointmentStatus, number>;
    all.forEach((a) => { c[a.status]++; });
    return c;
  }, [all]);
  const services = useMemo(() => [...new Map(all.map((a) => [a.serviceId, a.serviceNameSnapshot])).entries()], [all]);
  const coverages = useMemo(() => [...new Map(all.map((a) => [a.coverageId, a.coverageNameSnapshot])).entries()], [all]);

  const shown = all.filter((a) =>
    statuses.includes(a.status)
    && (!source || (source === 'admin' ? a.source === 'admin' : a.source !== 'admin'))
    && (!serviceId || a.serviceId === serviceId)
    && (!coverageId || a.coverageId === coverageId));

  const groups = new Map<string, typeof shown>();
  shown.forEach((a) => groups.set(a.date, [...(groups.get(a.date) ?? []), a]));

  const toggle = (s: AppointmentStatus) => setStatuses((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
  const preset = (a: string, b: string) => { setFrom(a); setTo(b); };
  const dirty = statuses.join() !== DEFAULT_STATUSES.join() || !!q || !!source || !!serviceId || !!coverageId || archived;
  const reset = () => { setStatuses(DEFAULT_STATUSES); setQ(''); setSource(''); setServiceId(''); setCoverageId(''); setArchived(false); };

  // Limpieza: archiva (no borra) lo que ya no importa. Se puede volver a ver con «Mostrar archivados».
  const archivable = shown.filter((a) => !a.archived && (a.status === 'cancelled' || a.status === 'completed' || a.status === 'no_show'));
  const archiveAll = useMutation({
    mutationFn: async () => { for (const a of archivable) await adminApi.updateAppointment({ appointmentId: a.appointmentId, archived: true }); },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin-appts'] }); void qc.invalidateQueries({ queryKey: ['admin-dashboard'] }); toast({ kind: 'ok', text: `${archivable.length} turnos archivados. No se borran: podés verlos con «Mostrar archivados».` }); },
    onError: (e) => { void qc.invalidateQueries({ queryKey: ['admin-appts'] }); toast({ kind: 'error', text: errorMessage(e) }); },
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Agenda" action={<button className="btn-primary" onClick={() => setAdding((v) => !v)} aria-expanded={adding}><Plus className="mr-2 h-4 w-4" aria-hidden />Cargar turno</button>} />
      {adding && <NewAppointment onDone={() => setAdding(false)} />}
      <Card className="space-y-5">
        <div>
          <p className="mb-2 font-semibold" id="f-st-l">Mostrar turnos</p>
          <div role="group" aria-labelledby="f-st-l" className="flex flex-wrap gap-2">
            {APPOINTMENT_STATUSES.map((s) => {
              const on = statuses.includes(s);
              return (
                <button key={s} type="button" aria-pressed={on} onClick={() => toggle(s)}
                  className={`min-h-[44px] rounded-full border-2 px-4 font-semibold transition-colors ${on ? 'border-petrol bg-petrol text-white' : 'border-line bg-surface text-ink hover:bg-petrol-soft'}`}>
                  {STATUS_LABEL[s]} <span className={on ? 'text-white/80' : 'text-muted'}>({counts[s]})</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-quiet !min-h-[40px]" onClick={() => preset(today, today)}>Hoy</button>
          <button className="btn-quiet !min-h-[40px]" onClick={() => preset(today, addDaysISO(today, 6))}>Próx. 7 días</button>
          <button className="btn-quiet !min-h-[40px]" onClick={() => preset(today, addDaysISO(today, 30))}>Próx. 30 días</button>
          <button className="btn-quiet !min-h-[40px]" onClick={() => preset(addDaysISO(today, -30), addDaysISO(today, 90))}>Último mes y próximos 3</button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Desde" htmlFor="f-from"><input id="f-from" type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Hasta" htmlFor="f-to"><input id="f-to" type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Buscar nombre o teléfono" htmlFor="f-q"><input id="f-q" className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} /></Field>
          <Field label="Origen" htmlFor="f-src">
            <select id="f-src" className={`${selectCls} w-full !min-h-[56px]`} value={source} onChange={(e) => setSource(e.target.value as Source)}>
              <option value="">Todos</option><option value="public">Pedidos desde la web</option><option value="admin">Cargados por la licenciada</option>
            </select>
          </Field>
          <Field label="Prestación" htmlFor="f-svc">
            <select id="f-svc" className={`${selectCls} w-full !min-h-[56px]`} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">Todas</option>{services.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Field>
          <Field label="Cobertura" htmlFor="f-cov">
            <select id="f-cov" className={`${selectCls} w-full !min-h-[56px]`} value={coverageId} onChange={(e) => setCoverageId(e.target.value)}>
              <option value="">Todas</option>{coverages.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={archived} onChange={(e) => setArchived(e.target.checked)} />Mostrar archivados</label>
          <div className="flex flex-wrap gap-2">
            {dirty && <button className="btn-quiet !min-h-[44px]" onClick={reset}><RotateCcw className="mr-2 h-4 w-4" aria-hidden />Restablecer filtros</button>}
            {archivable.length > 0 && (
              <button className="btn-quiet !min-h-[44px]" disabled={archiveAll.isPending}
                onClick={() => { if (window.confirm(`¿Archivar los ${archivable.length} turnos cancelados, atendidos o sin asistencia que se ven ahora? No se borran.`)) archiveAll.mutate(); }}>
                <Archive className="mr-2 h-4 w-4" aria-hidden />{archiveAll.isPending ? 'Archivando…' : `Archivar ${archivable.length} que ya no importan`}
              </button>
            )}
          </div>
        </div>
      </Card>
      {list.isLoading && <div aria-busy="true" className="h-10 animate-pulse rounded bg-line" />}
      {list.isError && <p role="alert" className="text-alert">No pudimos cargar la agenda.</p>}
      {list.data && <p className="text-muted" role="status">{shown.length === 0 ? 'No hay turnos con estos filtros.' : `${shown.length} ${shown.length === 1 ? 'turno' : 'turnos'}${all.length !== shown.length ? ` de ${all.length} en el período` : ''}.`}</p>}
      {[...groups.entries()].map(([date, items]) => (
        <section key={date} aria-labelledby={`d-${date}`}>
          <h2 id={`d-${date}`} className="mb-2 text-2xl text-petrol-dark first-letter:uppercase">{formatLongDate(date)}</h2>
          <div className="space-y-3">{items.map((a) => <AppointmentCard key={a.appointmentId} a={a} />)}</div>
        </section>
      ))}
    </div>
  );
}

function NewAppointment({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const catalog = useQuery({ queryKey: ['admin-catalog'], queryFn: adminApi.catalog });
  const [f, setF] = useState({ patientName: '', phone: '', email: '', serviceId: '', coverageId: '', date: todayAR(), startTime: '' });
  const [manual, setManual] = useState(false);
  const services = catalog.data?.services.filter((s) => s.active) ?? [];
  const coverages = catalog.data?.coverages.filter((c) => c.active) ?? [];
  const serviceId = f.serviceId || services[0]?.serviceId || '';
  const coverageId = f.coverageId || coverages[0]?.coverageId || '';
  const slots = useQuery({ queryKey: ['admin-slots', serviceId, f.date], queryFn: () => adminApi.slotsFor(serviceId, f.date), enabled: !!serviceId && !!f.date });
  const save = useMutation({
    mutationFn: () => adminApi.createAppointment({ ...f, serviceId, coverageId, override: manual }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin-appts'] }); void qc.invalidateQueries({ queryKey: ['admin-dashboard'] }); toast({ kind: 'ok', text: 'Turno cargado y confirmado.' }); onDone(); },
    onError: (e) => toast({ kind: 'error', text: errorMessage(e) }),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Card>
      <h2 className="mb-3 text-xl">Cargar turno manualmente</h2>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Nombre y apellido" htmlFor="n-name"><input id="n-name" required minLength={3} className={inputCls} value={f.patientName} onChange={set('patientName')} /></Field>
        <Field label="Teléfono" htmlFor="n-phone"><input id="n-phone" required type="tel" className={inputCls} value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Prestación" htmlFor="n-svc"><select id="n-svc" className={`${selectCls} w-full`} value={serviceId} onChange={set('serviceId')}>{services.map((s) => <option key={s.serviceId} value={s.serviceId}>{s.name}</option>)}</select></Field>
        <Field label="Cobertura" htmlFor="n-cov"><select id="n-cov" className={`${selectCls} w-full`} value={coverageId} onChange={set('coverageId')}>{coverages.map((c) => <option key={c.coverageId} value={c.coverageId}>{c.name}</option>)}</select></Field>
        <Field label="Fecha" htmlFor="n-date"><input id="n-date" type="date" required className={inputCls} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, startTime: '' })} /></Field>
        {manual
          ? <Field label="Hora" htmlFor="n-time"><input id="n-time" type="time" required className={inputCls} value={f.startTime} onChange={set('startTime')} /></Field>
          : <Field label="Horario libre" htmlFor="n-time"><select id="n-time" required className={`${selectCls} w-full`} value={f.startTime} onChange={set('startTime')}><option value="">{slots.data?.length === 0 ? 'Sin horarios libres' : 'Elegí un horario'}</option>{slots.data?.map((s) => <option key={s.startTime} value={s.startTime}>{s.startTime}</option>)}</select></Field>}
        <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" className="h-5 w-5" checked={manual} onChange={(e) => { setManual(e.target.checked); setF({ ...f, startTime: '' }); }} />Elegir una hora fuera del horario de atención</label>
        <div className="sm:col-span-2"><button className="btn-primary" disabled={save.isPending || !f.startTime}>{save.isPending ? 'Guardando…' : 'Guardar turno'}</button></div>
      </form>
    </Card>
  );
}
