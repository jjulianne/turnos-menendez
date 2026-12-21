import { Link } from 'react-router-dom';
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
        <Stat label="Turnos de hoy" value={d.counts.today} />
        <Stat label="Pendientes de confirmar" value={d.counts.pending} highlight={d.counts.pending > 0} />
        <Stat label="Próximos 7 días" value={d.counts.next7Days} />
      </div>
      <section aria-labelledby="h-pend">
        <h2 id="h-pend" className="mb-3 text-3xl">Solicitudes pendientes</h2>
        {d.pending.length === 0 ? <p className="text-muted">No hay solicitudes pendientes.</p> : <div className="space-y-3">{d.pending.map((a) => <AppointmentCard key={a.appointmentId} a={a} showDate />)}</div>}
      </section>
      <section aria-labelledby="h-today">
        <h2 id="h-today" className="mb-3 text-3xl">Agenda de hoy</h2>
        {d.today.length === 0 ? <p className="text-muted">No hay turnos para hoy.</p> : <div className="space-y-3">{d.today.map((a) => <AppointmentCard key={a.appointmentId} a={a} />)}</div>}
      </section>
      <Card><p>¿Primera vez? Revisá <Link className="text-petrol underline" to="/panel/disponibilidad">tus días y horarios de atención</Link>: hasta que los actives, nadie puede reservar.</p></Card>
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return <div className={`rounded-card border p-4 ${highlight ? 'border-ochre-line bg-ochre-soft' : 'border-line/70 bg-surface'} shadow-paper`}><p className="font-display text-5xl text-petrol-dark">{value}</p><p className="text-muted">{label}</p></div>;
}
