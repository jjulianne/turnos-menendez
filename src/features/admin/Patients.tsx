import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Search, UserRound } from 'lucide-react';
import { adminApi } from '@/services/api';
import WhatsAppIcon from '@/components/WhatsAppIcon';
import Modal from '@/components/Modal';
import { whatsappUrl } from '@/lib/contact';
import { dniDigits, formatDni } from '@/lib/dni';
import { formatShortDate } from '@/domain/time';
import type { Patient } from '@/domain/types';
import { inputCls } from '@/components/ui';
import { Card, PageHeader, StatusBadge } from './common';

type Filter = 'all' | 'many' | 'once' | 'never';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Todos' }, { id: 'many', label: 'Vinieron varias veces' }, { id: 'once', label: 'Vinieron una vez' }, { id: 'never', label: 'Todavía no vinieron' },
];
const PAGE = 60;

/** Cuántas veces vino, dicho como lo diría una persona. «Vino» = turno marcado como Atendido. */
export const visitsLabel = (n: number) => (n === 0 ? 'Todavía no vino' : n === 1 ? 'Vino 1 vez' : `Vino ${n} veces`);
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function Patients() {
  const q = useQuery({ queryKey: ['admin-patients'], queryFn: adminApi.patients });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<Patient | null>(null);
  const all = q.data?.patients ?? [];

  const counts = useMemo(() => ({
    all: all.length, many: all.filter((p) => p.attended > 1).length, once: all.filter((p) => p.attended === 1).length, never: all.filter((p) => p.attended === 0).length,
  }), [all]);
  const shown = useMemo(() => {
    const t = norm(search.trim()), d = dniDigits(search);
    return all.filter((p) => {
      if (filter === 'many' && p.attended <= 1) return false;
      if (filter === 'once' && p.attended !== 1) return false;
      if (filter === 'never' && p.attended !== 0) return false;
      if (!t) return true;
      return norm(p.name).includes(t) || (d.length >= 3 && (p.dni.includes(d) || p.phone.replace(/\D/g, '').includes(d)));
    });
  }, [all, search, filter]);

  return (
    <div className="space-y-5">
      <PageHeader title="Pacientes" hint="Quiénes vinieron y cuántas veces. Se arma solo con los turnos, agrupados por DNI." />

      {q.data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Pacientes" value={counts.all} />
          <Stat label="Vinieron al menos una vez" value={counts.many + counts.once} />
          <Stat label="Vinieron varias veces" value={counts.many} accent />
          <Stat label="Con turno próximo" value={all.filter((p) => p.upcoming > 0).length} />
        </div>
      )}

      <Card className="space-y-4 !p-3 sm:!p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden />
          <input type="search" aria-label="Buscar paciente" placeholder="Buscar por nombre, DNI o teléfono" className={`${inputCls} !min-h-[48px] !pl-12`} value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE); }} />
        </div>
        <div role="group" aria-label="Filtrar por visitas" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); setLimit(PAGE); }}
              className={`min-h-[44px] rounded-full border-2 px-4 font-semibold transition-colors ${filter === f.id ? 'border-petrol bg-petrol text-white' : 'border-line bg-surface hover:bg-petrol-soft'}`}>
              {f.label} <span className={filter === f.id ? 'text-white/80' : 'text-muted'}>({counts[f.id]})</span>
            </button>
          ))}
        </div>
      </Card>

      {q.isLoading && <div aria-busy="true" className="space-y-3"><div className="h-20 animate-pulse rounded-card bg-line/60" /><div className="h-20 animate-pulse rounded-card bg-line/40" /></div>}
      {q.isError && <p role="alert" className="text-alert">No pudimos cargar los pacientes. Probá de nuevo.</p>}
      {q.data && q.data.withoutDni > 0 && (
        <p className="rounded-card border-2 border-ochre-line bg-ochre-soft p-4">
          Hay <strong>{q.data.withoutDni}</strong> {q.data.withoutDni === 1 ? 'turno anterior' : 'turnos anteriores'} sin DNI que no figuran acá. Para sumarlos, abrí el turno en la <strong>Agenda</strong> y tocá «Agregar DNI».
        </p>
      )}
      {q.data && shown.length === 0 && (
        <Card className="flex flex-col items-center gap-3 py-12 text-center">
          <UserRound className="h-12 w-12 text-sage" aria-hidden />
          <p className="text-xl font-semibold">{all.length === 0 ? 'Todavía no hay pacientes con DNI.' : 'No hay pacientes con ese filtro.'}</p>
          {all.length === 0 && <p className="max-w-md text-muted">Aparecen solos cuando se reserva un turno con DNI, desde la web o cargado por vos.</p>}
        </Card>
      )}

      <ul className="space-y-3">
        {shown.slice(0, limit).map((p) => (
          <li key={p.dni}>
            <button type="button" onClick={() => setOpen(p)} aria-haspopup="dialog" className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-card border border-line/70 bg-surface p-4 text-left shadow-paper hover:border-petrol/40 hover:bg-paper/60 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
              <span className="min-w-0">
                <span className="block truncate text-lg font-semibold">{p.name}</span>
                <span className="block text-sm text-muted">DNI {formatDni(p.dni)} · {p.coverage}</span>
              </span>
              <span className="row-start-2 md:row-start-auto"><VisitPill n={p.attended} /></span>
              <span className="hidden text-sm text-muted md:block">
                {p.lastAttended ? <>Última vez: <strong className="text-ink">{formatShortDate(p.lastAttended)}</strong></> : 'Sin visitas'}
                {p.nextDate && <span className="block">Próximo: <strong className="text-ink">{formatShortDate(p.nextDate)} {p.nextTime}</strong></span>}
              </span>
              <ChevronRight className="col-start-2 row-span-2 row-start-1 h-5 w-5 text-muted md:col-start-auto md:row-span-1 md:row-start-auto" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {shown.length > limit && <div className="text-center"><button className="btn-quiet" onClick={() => setLimit(limit + PAGE)}>Mostrar más ({shown.length - limit})</button></div>}

      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} description={open ? `DNI ${formatDni(open.dni)}` : undefined} size="lg">
        {open && <PatientDetail p={open} />}
      </Modal>
    </div>
  );
}

function VisitPill({ n }: { n: number }) {
  const style = n > 1 ? 'bg-sage-soft text-sage-deep ring-sage/40' : n === 1 ? 'bg-petrol-soft text-petrol-dark ring-petrol/20' : 'bg-line/60 text-ink ring-line';
  return <span className={`inline-block whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold ring-1 ${style}`}>{visitsLabel(n)}</span>;
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return <div className={`rounded-card border p-4 shadow-paper ${accent ? 'border-sage/40 bg-sage-soft' : 'border-line/70 bg-surface'}`}><p className="font-display text-4xl text-petrol-dark">{value}</p><p className="text-sm text-muted">{label}</p></div>;
}

function PatientDetail({ p }: { p: Patient }) {
  const wa = whatsappUrl(p.phone);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3"><VisitPill n={p.attended} />{p.upcoming > 0 && <span className="rounded-full bg-ochre-soft px-3 py-1 text-sm font-semibold text-ochre ring-1 ring-ochre-line">Tiene turno próximo</span>}</div>
      <dl className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl bg-sage-soft p-3"><dd className="font-display text-3xl text-sage-deep">{p.attended}</dd><dt className="text-sm text-muted">Vino</dt></div>
        <div className="rounded-xl bg-paper p-3"><dd className="font-display text-3xl text-ink">{p.noShow}</dd><dt className="text-sm text-muted">No vino</dt></div>
        <div className="rounded-xl bg-paper p-3"><dd className="font-display text-3xl text-ink">{p.cancelled}</dd><dt className="text-sm text-muted">Canceló</dt></div>
      </dl>
      <p className="flex flex-wrap gap-x-5 gap-y-2">
        {wa && <a className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#E3F6EA] px-4 font-semibold text-[#14733A] hover:bg-[#D2F0DD]" href={wa} target="_blank" rel="noreferrer"><WhatsAppIcon className="h-5 w-5" />WhatsApp · {p.phone}</a>}
        {!wa && <span>{p.phone}</span>}
        {p.email && <a className="inline-flex min-h-[44px] items-center break-all text-petrol underline underline-offset-4" href={`mailto:${p.email}`}>{p.email}</a>}
      </p>
      <p className="text-muted">Cobertura: <strong className="text-ink">{p.coverage}</strong>{p.firstAttended && <> · Primera visita: <strong className="text-ink">{formatShortDate(p.firstAttended)}</strong></>}</p>
      <section aria-labelledby="hist">
        <h3 id="hist" className="mb-2 text-xl">Historial de turnos</h3>
        <ol className="divide-y divide-line/70 overflow-hidden rounded-xl border border-line/70">
          {p.history.map((h, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 bg-surface px-4 py-3">
              <span><span className="font-mono font-semibold text-petrol-dark">{h.startTime}</span> · {formatShortDate(h.date)}<span className="block text-sm text-muted">{h.service} · {h.coverage}</span></span>
              <StatusBadge status={h.status} />
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
