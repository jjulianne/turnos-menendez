import { Link } from 'react-router-dom';
import { CalendarCheck, CalendarRange, Hourglass, type LucideIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { adminApi } from '@/services/api';
import { formatLongDate } from '@/domain/time';
import AppointmentCard from './AppointmentCard';
import { Card, PageHeader } from './common';

export default function Dashboard() {
  const q = useQuery({ queryKey: ['admin-dashboard'], queryFn: adminApi.dashboard, refetchInterval: 60_000 });
  if (q.isLoading) return <div aria-busy="true" className="h-10 w-1/2 animate-pulse rounded bg-line" />;
  if (q.isError || !q.data) return <p role="alert" className="text-alert">No pudimos cargar el resumen. Recargá la página.</p>;
  const d = q.data;
  return (
    <div className="space-y-8">
      <PageHeader title="Inicio" hint={formatLongDate(d.today_date)} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat icon={CalendarCheck} label="Turnos de hoy" value={d.counts.today} />
        <Stat icon={Hourglass} label="Pendientes de confirmar" value={d.counts.pending} highlight={d.counts.pending > 0} />
        <Stat icon={CalendarRange} label="Próximos 7 días" value={d.counts.next7Days} />
      </div>
      <section aria-labelledby="h-pend">
        <h2 id="h-pend" className="mb-3 flex items-center gap-3 text-2xl">Solicitudes pendientes{d.pending.length > 0 && <span className="rounded-full bg-ochre-soft px-3 py-0.5 text-base font-semibold text-ochre ring-1 ring-ochre-line">{d.pending.length}</span>}</h2>
        {d.pending.length === 0 ? <p className="text-muted">No hay solicitudes pendientes.</p> : <div className="space-y-3">{d.pending.map((a) => <AppointmentCard key={a.appointmentId} a={a} showDate />)}</div>}
      </section>
      <section aria-labelledby="h-today">
        <h2 id="h-today" className="mb-3 flex items-center gap-3 text-2xl">Agenda de hoy{d.today.length > 0 && <span className="rounded-full bg-petrol-soft px-3 py-0.5 text-base font-semibold text-petrol-dark">{d.today.length}</span>}</h2>
        {d.today.length === 0 ? <p className="text-muted">No hay turnos para hoy.</p> : <div className="space-y-3">{d.today.map((a) => <AppointmentCard key={a.appointmentId} a={a} />)}</div>}
      </section>
      <Card><p>¿Primera vez? Revisá <Link className="text-petrol underline" to="/panel/disponibilidad">tus días y horarios de atención</Link>: hasta que los actives, nadie puede reservar.</p></Card>
    </div>
  );
}

function Stat({ icon: Icon, label, value, highlight }: { icon: LucideIcon; label: string; value: number; highlight?: boolean }) {
  return (
    <div className={`flex items-center gap-4 rounded-card border p-4 shadow-paper ${highlight ? 'border-ochre-line bg-ochre-soft' : 'border-line/70 bg-surface'}`}>
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${highlight ? 'bg-white/70 text-ochre' : 'bg-petrol-soft text-petrol'}`}><Icon className="h-6 w-6" aria-hidden /></span>
      <div><p className="font-display text-4xl leading-none text-petrol-dark">{value}</p><p className="mt-1 text-muted">{label}</p></div>
    </div>
  );
}
