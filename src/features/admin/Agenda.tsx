import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { adminApi, errorMessage } from '@/services/api';
import { addDaysISO, formatLongDate, todayAR } from '@/domain/time';
import { APPOINTMENT_STATUSES } from '@/domain/types';
import { STATUS_LABEL } from '@/domain/status';
import { Field, inputCls } from '@/components/ui';
import AppointmentCard from './AppointmentCard';
import { Card, selectCls, useToast } from './common';

export default function Agenda() {
  const today = todayAR();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDaysISO(today, 30));
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const list = useQuery({ queryKey: ['admin-appts', from, to, status, q], queryFn: () => adminApi.appointments({ from, to, status, q }) });
  const preset = (a: string, b: string) => { setFrom(a); setTo(b); };
  const groups = new Map<string, NonNullable<typeof list.data>['appointments']>();
  list.data?.appointments.forEach((a) => groups.set(a.date, [...(groups.get(a.date) ?? []), a]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Agenda</h1>
        <button className="btn-primary" onClick={() => setAdding((v) => !v)} aria-expanded={adding}><Plus className="mr-2 h-4 w-4" aria-hidden />Cargar turno</button>
      </div>
      {adding && <NewAppointment onDone={() => setAdding(false)} />}
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <button className="btn-quiet !min-h-[40px]" onClick={() => preset(today, today)}>Hoy</button>
          <button className="btn-quiet !min-h-[40px]" onClick={() => preset(today, addDaysISO(today, 6))}>Próx. 7 días</button>
          <button className="btn-quiet !min-h-[40px]" onClick={() => preset(today, addDaysISO(today, 30))}>Próx. 30 días</button>
          <button className="btn-quiet !min-h-[40px]" onClick={() => preset(addDaysISO(today, -30), addDaysISO(today, 90))}>Último mes y próximos 3</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Desde" htmlFor="f-from"><input id="f-from" type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Hasta" htmlFor="f-to"><input id="f-to" type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Estado" htmlFor="f-st">
            <select id="f-st" className={`${selectCls} w-full`} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Todos</option>{APPOINTMENT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </Field>
          <Field label="Buscar nombre o teléfono" htmlFor="f-q"><input id="f-q" className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        </div>
      </Card>
      {list.isLoading && <div aria-busy="true" className="h-10 animate-pulse rounded bg-line" />}
      {list.isError && <p role="alert" className="text-alert">No pudimos cargar la agenda.</p>}
      {list.data && list.data.appointments.length === 0 && <p className="text-muted">No hay turnos con estos filtros.</p>}
      {[...groups.entries()].map(([date, items]) => (
        <section key={date} aria-labelledby={`d-${date}`}>
          <h2 id={`d-${date}`} className="mb-2 text-xl capitalize">{formatLongDate(date)}</h2>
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
