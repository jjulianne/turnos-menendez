import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, CalendarDays, CalendarX2, ChevronDown, ChevronLeft, ChevronRight, Plus, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { adminApi, errorMessage } from '@/services/api';
import { addDaysISO, dayNumber, formatLongDate, mondayOf, monthName, todayAR, weekdayOf, WEEKDAY_NAMES } from '@/domain/time';
import { APPOINTMENT_STATUSES, type Appointment, type AppointmentStatus } from '@/domain/types';
import { inputCls } from '@/components/ui';
import Modal from '@/components/Modal';
import AppointmentCard from './AppointmentCard';
import DatePicker from './DatePicker';
import NewAppointment from './NewAppointment';
import { Card, PageHeader, selectCls, useToast } from './common';

type Mode = 'day' | 'week' | 'upcoming';
type Tab = 'all' | AppointmentStatus;
type Source = '' | 'public' | 'admin';

const MODES: { id: Mode; label: string }[] = [{ id: 'day', label: 'Día' }, { id: 'week', label: 'Semana' }, { id: 'upcoming', label: 'Próximos' }];
const TABS: { id: Tab; label: string }[] = [
  { id: 'all', label: 'Todos' }, { id: 'pending', label: 'Pendientes' }, { id: 'confirmed', label: 'Confirmados' },
  { id: 'completed', label: 'Atendidos' }, { id: 'no_show', label: 'Ausentes' }, { id: 'cancelled', label: 'Cancelados' },
];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function Agenda() {
  const today = todayAR();
  const qc = useQueryClient();
  const toast = useToast();
  const [day, setDay] = useState(today);
  const [mode, setMode] = useState<Mode>('day');
  const [tab, setTab] = useState<Tab>('all');
  const [q, setQ] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [source, setSource] = useState<Source>('');
  const [serviceId, setServiceId] = useState('');
  const [coverageId, setCoverageId] = useState('');
  const [archived, setArchived] = useState(false);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);

  // Buscar por nombre, DNI o teléfono recorre todas las fechas (un año hacia cada lado), no solo el día que se está mirando.
  const searching = q.trim().length >= 2;
  const range = searching ? { from: addDaysISO(today, -365), to: addDaysISO(today, 365) }
    : mode === 'day' ? { from: day, to: day }
      : mode === 'week' ? { from: mondayOf(day), to: addDaysISO(mondayOf(day), 6) }
        : { from: day, to: addDaysISO(day, 30) };

  const list = useQuery({ queryKey: ['admin-appts', range.from, range.to, searching ? q.trim() : '', archived], queryFn: () => adminApi.appointments({ ...range, q: searching ? q.trim() : '', includeArchived: archived }) });
  const all = list.data?.appointments ?? [];

  const services = useMemo(() => [...new Map(all.map((a) => [a.serviceId, a.serviceNameSnapshot])).entries()], [all]);
  const coverages = useMemo(() => [...new Map(all.map((a) => [a.coverageId, a.coverageNameSnapshot])).entries()], [all]);
  const filtered = all.filter((a) =>
    (!source || (source === 'admin' ? a.source === 'admin' : a.source !== 'admin'))
    && (!serviceId || a.serviceId === serviceId) && (!coverageId || a.coverageId === coverageId));
  const counts = useMemo(() => {
    const c = { all: filtered.length, ...Object.fromEntries(APPOINTMENT_STATUSES.map((s) => [s, 0])) } as Record<Tab, number>;
    filtered.forEach((a) => { c[a.status]++; });
    return c;
  }, [filtered]);
  const shown = filtered.filter((a) => tab === 'all' || a.status === tab);

  const groups = new Map<string, Appointment[]>();
  shown.forEach((a) => groups.set(a.date, [...(groups.get(a.date) ?? []), a]));

  const step = mode === 'week' ? 7 : 1;
  const openDay = (d: string) => { setDay(d); setMode('day'); setQ(''); };
  const dirty = !!source || !!serviceId || !!coverageId || archived;
  const reset = () => { setSource(''); setServiceId(''); setCoverageId(''); setArchived(false); };

  const archivable = shown.filter((a) => !a.archived && (a.status === 'cancelled' || a.status === 'completed' || a.status === 'no_show'));
  const archiveAll = useMutation({
    mutationFn: async () => { for (const a of archivable) await adminApi.updateAppointment({ appointmentId: a.appointmentId, archived: true }); },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin-appts'] }); void qc.invalidateQueries({ queryKey: ['admin-dashboard'] }); toast({ kind: 'ok', text: `${archivable.length} turnos archivados. No se borran: podés verlos con «Mostrar archivados».` }); },
    onError: (e) => { void qc.invalidateQueries({ queryKey: ['admin-appts'] }); toast({ kind: 'error', text: errorMessage(e) }); },
  });

  const title = searching ? 'Resultados de la búsqueda'
    : mode === 'day' ? cap(formatLongDate(day))
      : mode === 'week' ? weekTitle(range.from, range.to)
        : 'Próximos 30 días';

  return (
    <div className="space-y-5">
      <PageHeader title="Agenda" hint="Elegí un día, una semana o buscá a un paciente." action={<button className="btn-primary" onClick={() => setAdding(true)}><Plus className="mr-2 h-5 w-5" aria-hidden />Cargar turno</button>} />

      <Card className="space-y-4 !p-3 sm:!p-5">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {!searching && mode !== 'upcoming' && <button type="button" className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-line hover:bg-petrol-soft" aria-label={mode === 'week' ? 'Semana anterior' : 'Día anterior'} onClick={() => setDay(addDaysISO(day, -step))}><ChevronLeft className="h-6 w-6" aria-hidden /></button>}
          {searching
            ? <h2 className="min-w-0 flex-1 text-2xl text-petrol-dark">{title}</h2>
            : <button type="button" onClick={() => setPicking(true)} aria-haspopup="dialog" className="group flex min-h-[48px] min-w-0 flex-1 items-center gap-3 rounded-xl border-2 border-line px-4 text-left hover:border-petrol/50 hover:bg-petrol-soft/50 sm:max-w-[400px] sm:min-w-[260px]">
              <CalendarDays className="h-6 w-6 shrink-0 text-petrol" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-display text-lg font-semibold text-petrol-dark">{title}</span>
              <ChevronDown className="h-5 w-5 shrink-0 text-muted" aria-hidden />
              <span className="sr-only">Elegir otra fecha</span>
            </button>}
          {!searching && mode !== 'upcoming' && <button type="button" className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-line hover:bg-petrol-soft" aria-label={mode === 'week' ? 'Semana siguiente' : 'Día siguiente'} onClick={() => setDay(addDaysISO(day, step))}><ChevronRight className="h-6 w-6" aria-hidden /></button>}
          {!searching && day !== today && <button type="button" className="btn-quiet !min-h-[48px] !px-5" onClick={() => setDay(today)}>Hoy</button>}
          {!searching && (
            <div role="group" aria-label="Vista" className="ml-auto flex rounded-xl bg-paper p-1">
              {MODES.map((m) => <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)} className={`min-h-[42px] rounded-lg px-4 font-semibold transition-colors ${mode === m.id ? 'bg-petrol text-white shadow-paper' : 'text-ink hover:bg-petrol-soft'}`}>{m.label}</button>)}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden />
            <input type="search" aria-label="Buscar paciente por nombre, DNI o teléfono" placeholder="Buscar por nombre, DNI o teléfono" className={`${inputCls} !min-h-[48px] !pl-12`} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)} className="btn-quiet !min-h-[48px] !px-5"><SlidersHorizontal className="mr-2 h-5 w-5" aria-hidden />Filtros{dirty && <span className="ml-2 h-2.5 w-2.5 rounded-full bg-ochre" aria-label="hay filtros activos" />}</button>
        </div>

        {filtersOpen && (
          <div className="grid gap-4 rounded-xl bg-paper p-4 sm:grid-cols-3">
            <label className="block"><span className="mb-1 block font-semibold">Origen</span>
              <select className={`${selectCls} w-full !min-h-[48px]`} value={source} onChange={(e) => setSource(e.target.value as Source)}><option value="">Todos</option><option value="public">Pedidos desde la web</option><option value="admin">Cargados por la licenciada</option></select></label>
            <label className="block"><span className="mb-1 block font-semibold">Prestación</span>
              <select className={`${selectCls} w-full !min-h-[48px]`} value={serviceId} onChange={(e) => setServiceId(e.target.value)}><option value="">Todas</option>{services.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
            <label className="block"><span className="mb-1 block font-semibold">Cobertura</span>
              <select className={`${selectCls} w-full !min-h-[48px]`} value={coverageId} onChange={(e) => setCoverageId(e.target.value)}><option value="">Todas</option>{coverages.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 sm:col-span-3">
              <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={archived} onChange={(e) => setArchived(e.target.checked)} />Mostrar archivados</label>
              <div className="flex flex-wrap gap-2">
                {dirty && <button className="btn-quiet !min-h-[44px]" onClick={reset}><RotateCcw className="mr-2 h-4 w-4" aria-hidden />Restablecer</button>}
                {archivable.length > 0 && (
                  <button className="btn-quiet !min-h-[44px]" disabled={archiveAll.isPending}
                    onClick={() => { if (window.confirm(`¿Archivar los ${archivable.length} turnos cancelados, atendidos o sin asistencia que se ven ahora? No se borran.`)) archiveAll.mutate(); }}>
                    <Archive className="mr-2 h-4 w-4" aria-hidden />{archiveAll.isPending ? 'Archivando…' : `Archivar ${archivable.length} que ya no importan`}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <div role="tablist" aria-label="Estado de los turnos" className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1">
          {TABS.map((t) => {
            const on = tab === t.id;
            return (
              <button key={t.id} role="tab" aria-selected={on} type="button" onClick={() => setTab(t.id)}
                className={`relative flex min-h-[48px] shrink-0 items-center gap-1.5 px-2 text-[15px] font-semibold transition-colors sm:px-2.5 sm:text-base ${on ? 'text-petrol-dark' : 'text-muted hover:text-ink'}`}>
                {t.label}
                <span className={`rounded-full px-1.5 text-sm ${on ? 'bg-petrol text-white' : 'bg-line/60 text-ink'}`}>{counts[t.id]}</span>
                {on && <span className="absolute inset-x-2 -bottom-px h-[3px] rounded-full bg-petrol" aria-hidden />}
              </button>
            );
          })}
        </div>
      </Card>

      {list.isLoading && <div aria-busy="true" className="space-y-3"><div className="h-20 animate-pulse rounded-card bg-line/60" /><div className="h-20 animate-pulse rounded-card bg-line/40" /></div>}
      {list.isError && <p role="alert" className="text-alert">No pudimos cargar la agenda. Probá de nuevo.</p>}

      {list.data && shown.length === 0 && (
        <Card className="flex flex-col items-center gap-3 py-12 text-center">
          <CalendarX2 className="h-12 w-12 text-sage" aria-hidden />
          <p className="text-xl font-semibold">{searching ? 'No encontramos turnos con esa búsqueda.' : tab === 'all' ? 'No hay turnos en este período.' : 'No hay turnos con ese estado.'}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {tab !== 'all' && <button className="btn-quiet !min-h-[44px]" onClick={() => setTab('all')}>Ver todos</button>}
            {!searching && day !== today && <button className="btn-quiet !min-h-[44px]" onClick={() => setDay(today)}>Ir a hoy</button>}
            <button className="btn-primary !min-h-[44px]" onClick={() => setAdding(true)}>Cargar un turno</button>
          </div>
        </Card>
      )}

      {shown.length > 0 && mode === 'day' && !searching && <div className="space-y-3">{shown.map((a) => <AppointmentCard key={a.appointmentId} a={a} />)}</div>}

      {shown.length > 0 && mode === 'week' && !searching && (
        <>
          <WeekBoard from={range.from} byDate={groups} today={today} onOpenDay={openDay} />
          <div className="space-y-6 md:hidden"><DayGroups groups={groups} /></div>
        </>
      )}

      {shown.length > 0 && (mode === 'upcoming' || searching) && <DayGroups groups={groups} />}

      <Modal open={picking} onClose={() => setPicking(false)} title="Elegí un día" description="Los números muestran cuántos turnos hay cada día." size="sm">
        <DatePicker value={day} onPick={(d) => { setDay(d); if (mode === 'upcoming') setMode('day'); setPicking(false); }} />
      </Modal>
      <Modal open={adding} onClose={() => setAdding(false)} title="Cargar turno" description="Queda confirmado. Es para turnos que anotás vos misma." size="lg">
        <NewAppointment initialDate={day} onDone={() => setAdding(false)} />
      </Modal>
    </div>
  );
}

function weekTitle(from: string, to: string): string {
  const [fm, tm] = [Number(from.slice(5, 7)), Number(to.slice(5, 7))];
  return fm === tm ? `Semana del ${dayNumber(from)} al ${dayNumber(to)} de ${monthName(fm)}` : `Semana del ${dayNumber(from)} de ${monthName(fm)} al ${dayNumber(to)} de ${monthName(tm)}`;
}

/** Lista agrupada por fecha (se usa en «Próximos», en las búsquedas y en la semana en pantallas chicas). */
function DayGroups({ groups }: { groups: Map<string, Appointment[]> }) {
  return (
    <>
      {[...groups.entries()].map(([date, items]) => (
        <section key={date} aria-labelledby={`d-${date}`}>
          <h2 id={`d-${date}`} className="mb-2 text-2xl text-petrol-dark first-letter:uppercase">{formatLongDate(date)}</h2>
          <div className="space-y-3">{items.map((a) => <AppointmentCard key={a.appointmentId} a={a} />)}</div>
        </section>
      ))}
    </>
  );
}

const CHIP: Record<AppointmentStatus, string> = {
  pending: 'border-ochre bg-ochre-soft/60', confirmed: 'border-petrol bg-petrol-soft/60', completed: 'border-sage bg-sage-soft/70',
  no_show: 'border-muted/50 bg-line/40', cancelled: 'border-alert/30 bg-paper text-muted line-through',
};

/** Semana en columnas (como el calendario del sistema anterior). Tocar un día o un turno abre ese día. */
function WeekBoard({ from, byDate, today, onOpenDay }: { from: string; byDate: Map<string, Appointment[]>; today: string; onOpenDay: (d: string) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysISO(from, i)).filter((d, i) => i < 5 || byDate.has(d));
  return (
    <div className="hidden gap-3 md:grid" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
      {days.map((d) => {
        const items = byDate.get(d) ?? [];
        return (
          <section key={d} aria-label={formatLongDate(d)} className={`rounded-card border bg-surface p-3 shadow-paper ${d === today ? 'border-petrol ring-2 ring-petrol/20' : 'border-line/70'}`}>
            <button type="button" onClick={() => onOpenDay(d)} className="mb-3 block w-full rounded-lg text-left hover:bg-petrol-soft/60">
              <span className="font-display text-4xl leading-none text-petrol-dark">{dayNumber(d)}</span>
              <span className="ml-2 text-base capitalize text-muted">{WEEKDAY_NAMES[weekdayOf(d)]}</span>
            </button>
            <ul className="space-y-2">
              {items.length === 0 && <li className="py-2 text-center text-muted/70">—</li>}
              {items.map((a) => (
                <li key={a.appointmentId}>
                  <button type="button" onClick={() => onOpenDay(d)} className={`block w-full rounded-lg border-l-4 px-2.5 py-2 text-left text-sm hover:brightness-95 ${CHIP[a.status]}`}>
                    <span className="block font-mono font-semibold">{a.startTime}</span>
                    <span className="block truncate font-semibold">{a.patientName}</span>
                    <span className="block truncate text-xs text-muted">{a.coverageNameSnapshot}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
