import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { adminApi } from '@/services/api';
import { WEEKDAY_SHORT, daysInMonth, formatLongDate, monthName, todayAR, weekdayOf } from '@/domain/time';

interface Props { value: string; onPick: (iso: string) => void }

/** Calendario mensual para elegir el día de la agenda. Marca cuántos turnos hay cada día (ámbar si alguno está pendiente). */
export default function DatePicker({ value, onPick }: Props) {
  const today = todayAR();
  const [year, setYear] = useState(Number(value.slice(0, 4)));
  const [month, setMonth] = useState(Number(value.slice(5, 7)));
  const pad = (n: number) => String(n).padStart(2, '0');
  const total = daysInMonth(year, month);
  const from = `${year}-${pad(month)}-01`, to = `${year}-${pad(month)}-${pad(total)}`;
  const q = useQuery({ queryKey: ['admin-month', from, to], queryFn: () => adminApi.appointments({ from, to }), staleTime: 20_000 });

  const byDay = new Map<string, { n: number; pending: boolean }>();
  (q.data?.appointments ?? []).forEach((a) => {
    if (a.status === 'cancelled') return;
    const cur = byDay.get(a.date) ?? { n: 0, pending: false };
    byDay.set(a.date, { n: cur.n + 1, pending: cur.pending || a.status === 'pending' });
  });

  const go = (delta: number) => { const d = new Date(Date.UTC(year, month - 1 + delta, 1)); setYear(d.getUTCFullYear()); setMonth(d.getUTCMonth() + 1); };
  const offset = (weekdayOf(from) + 6) % 7; // lunes = 0

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <button type="button" onClick={() => go(-1)} aria-label="Mes anterior" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-petrol-soft"><ChevronLeft className="h-6 w-6" aria-hidden /></button>
        <p className="text-xl font-semibold capitalize text-petrol-dark" aria-live="polite">{monthName(month)} {year}</p>
        <button type="button" onClick={() => go(1)} aria-label="Mes siguiente" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-petrol-soft"><ChevronRight className="h-6 w-6" aria-hidden /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-sm font-semibold text-muted" aria-hidden>{WEEKDAY_SHORT.map((d, i) => <div key={i} className="py-1">{d}</div>)}</div>
      <div className={`grid grid-cols-7 gap-1 transition-opacity ${q.isFetching ? 'opacity-60' : ''}`}>
        {Array.from({ length: offset }, (_, i) => <div key={`b${i}`} />)}
        {Array.from({ length: total }, (_, i) => {
          const iso = `${year}-${pad(month)}-${pad(i + 1)}`;
          const info = byDay.get(iso);
          const sel = iso === value, isToday = iso === today;
          const weekend = weekdayOf(iso) === 0 || weekdayOf(iso) === 6;
          return (
            <button key={iso} type="button" onClick={() => onPick(iso)} aria-pressed={sel} aria-current={isToday ? 'date' : undefined}
              aria-label={`${formatLongDate(iso)}${info ? `, ${info.n} ${info.n === 1 ? 'turno' : 'turnos'}` : ', sin turnos'}`}
              className={`relative flex min-h-[52px] flex-col items-center justify-center rounded-xl text-lg transition-colors ${sel ? 'bg-petrol font-bold text-white' : `hover:bg-petrol-soft ${weekend ? 'text-muted' : 'text-ink'} ${isToday ? 'ring-2 ring-petrol/50' : ''}`}`}>
              <span className={info && !sel ? 'font-bold' : ''}>{i + 1}</span>
              {info ? (
                <span className={`mt-0.5 rounded-full px-1.5 text-[11px] font-bold leading-4 ${sel ? 'bg-white/25 text-white' : info.pending ? 'bg-ochre-soft text-ochre ring-1 ring-ochre-line' : 'bg-petrol-soft text-petrol-dark'}`}>{info.n}</span>
              ) : <span className="h-4" />}
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-sm text-muted">
        <p className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-full bg-petrol-soft ring-1 ring-petrol/20" aria-hidden />Turnos</span>
          <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-full bg-ochre-soft ring-1 ring-ochre-line" aria-hidden />Con pendientes</span>
        </p>
        <button type="button" className="btn-quiet !min-h-[44px] !px-5" onClick={() => onPick(today)}>Ir a hoy</button>
      </div>
      {q.isError && <p role="alert" className="mt-3 text-alert">No pudimos cargar los turnos del mes.</p>}
    </div>
  );
}
