import { ChevronLeft, ChevronRight } from 'lucide-react';
import Spinner from './Spinner';
import { WEEKDAY_NAMES, WEEKDAY_SHORT, daysInMonth, formatLongDate, monthName, weekdayOf } from '@/domain/time';

interface Props {
  year: number;
  month: number; // 1–12
  onMonthChange: (year: number, month: number) => void;
  canPrev: boolean;
  canNext: boolean;
  /** Fechas ISO con horarios disponibles. */
  available: Set<string>;
  /** Días de la semana de atención (0 = domingo … 6 = sábado). Se resaltan para que se entienda de un vistazo. */
  openWeekdays?: number[];
  selected?: string;
  onSelect: (iso: string) => void;
  loading?: boolean;
}

/** Calendario mensual accesible (semana lunes–domingo). Solo los días con turnos libres son seleccionables. */
export default function Calendar({ year, month, onMonthChange, canPrev, canNext, available, selected, onSelect, loading, openWeekdays = [] }: Props) {
  const isOpenDay = (wd: number) => openWeekdays.includes(wd);
  const openNames = [1, 2, 3, 4, 5, 6, 0].filter(isOpenDay).map((d) => WEEKDAY_NAMES[d]);
  const total = daysInMonth(year, month);
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const offset = (weekdayOf(first) + 6) % 7; // lunes = 0
  const go = (delta: number) => {
    const d = new Date(Date.UTC(year, month - 1 + delta, 1));
    onMonthChange(d.getUTCFullYear(), d.getUTCMonth() + 1);
  };
  return (
    <div className="rounded-card border-2 border-line bg-surface p-4 sm:p-6" aria-busy={loading}>
      <div className="mb-3 flex items-center justify-between">
        <button type="button" className="btn-quiet !min-h-[56px] !px-4 disabled:opacity-40" onClick={() => go(-1)} disabled={!canPrev} aria-label="Mes anterior"><ChevronLeft className="h-6 w-6" aria-hidden /></button>
        <h3 className="whitespace-nowrap text-xl capitalize sm:text-2xl" aria-live="polite">{monthName(month)} {year}</h3>
        <button type="button" className="btn-quiet !min-h-[56px] !px-4 disabled:opacity-40" onClick={() => go(1)} disabled={!canNext} aria-label="Mes siguiente"><ChevronRight className="h-6 w-6" aria-hidden /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-muted" aria-hidden>
        {WEEKDAY_SHORT.map((d, i) => (
          <div key={i} className={`rounded-lg py-2 text-base font-semibold ${isOpenDay((i + 1) % 7) ? 'bg-sage text-white' : 'text-muted/60'}`}>{d}</div>
        ))}
      </div>
      <div className="relative">
      <div className={`grid grid-cols-7 gap-1 transition-opacity duration-200 ${loading ? 'pointer-events-none opacity-30' : ''}`} aria-hidden={loading || undefined}>
        {Array.from({ length: offset }, (_, i) => <div key={`b${i}`} />)}
        {Array.from({ length: total }, (_, i) => {
          const iso = `${year}-${String(month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
          const ok = available.has(iso);
          const sel = selected === iso;
          const openDay = isOpenDay(weekdayOf(iso));
          return (
            <button
              key={iso} type="button" disabled={!ok} aria-pressed={sel}
              aria-label={`${formatLongDate(iso)}${ok ? '' : ', sin turnos disponibles'}`}
              onClick={() => onSelect(iso)}
              className={`min-h-[52px] rounded-xl text-xl transition-colors ${sel ? 'bg-petrol font-bold text-white' : ok ? 'border-2 border-petrol/30 bg-petrol-soft font-bold text-petrol-dark hover:bg-sage-soft' : openDay ? 'bg-sage-soft/70 text-muted/70' : 'text-muted/40'}`}
            >{i + 1}</button>
          );
        })}
      </div>
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center" role="status">
          <p className="flex items-center gap-3 rounded-2xl border-2 border-petrol/20 bg-surface px-5 py-3 text-lg font-semibold text-petrol-dark shadow-paper">
            <Spinner className="h-6 w-6 text-petrol" />Verificando días disponibles…
          </p>
        </div>
      )}
      </div>
      {openNames.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-line pt-4 text-base">
          <p><span className="mr-2 inline-block h-3 w-3 rounded-sm bg-sage align-middle" aria-hidden />Los días en verde son los que atendemos: <strong>{openNames.join(', ')}</strong>.</p>
          <p><span className="mr-2 inline-block h-3 w-3 rounded-sm border-2 border-petrol/30 bg-petrol-soft align-middle" aria-hidden />Los números marcados tienen turnos libres. Tocá uno para elegirlo.</p>
        </div>
      )}
    </div>
  );
}
