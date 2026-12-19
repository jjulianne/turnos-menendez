import { ChevronLeft, ChevronRight } from 'lucide-react';
import { WEEKDAY_SHORT, daysInMonth, formatLongDate, monthName, weekdayOf } from '@/domain/time';

interface Props {
  year: number;
  month: number; // 1–12
  onMonthChange: (year: number, month: number) => void;
  canPrev: boolean;
  canNext: boolean;
  /** Fechas ISO con horarios disponibles. */
  available: Set<string>;
  selected?: string;
  onSelect: (iso: string) => void;
  loading?: boolean;
}

/** Calendario mensual accesible (semana lunes–domingo). Solo los días con turnos libres son seleccionables. */
export default function Calendar({ year, month, onMonthChange, canPrev, canNext, available, selected, onSelect, loading }: Props) {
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
        <h3 className="text-2xl capitalize" aria-live="polite">{monthName(month)} {year}</h3>
        <button type="button" className="btn-quiet !min-h-[56px] !px-4 disabled:opacity-40" onClick={() => go(1)} disabled={!canNext} aria-label="Mes siguiente"><ChevronRight className="h-6 w-6" aria-hidden /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-muted" aria-hidden>
        {WEEKDAY_SHORT.map((d, i) => <div key={i} className="py-2 text-base font-semibold">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: offset }, (_, i) => <div key={`b${i}`} />)}
        {Array.from({ length: total }, (_, i) => {
          const iso = `${year}-${String(month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
          const ok = available.has(iso);
          const sel = selected === iso;
          return (
            <button
              key={iso} type="button" disabled={!ok} aria-pressed={sel}
              aria-label={`${formatLongDate(iso)}${ok ? '' : ', sin turnos disponibles'}`}
              onClick={() => onSelect(iso)}
              className={`min-h-[52px] rounded-xl text-xl transition-colors ${sel ? 'bg-petrol font-bold text-white' : ok ? 'border-2 border-petrol/30 bg-petrol-soft font-bold text-petrol-dark hover:bg-sage-soft' : 'text-muted/45'}`}
            >{i + 1}</button>
          );
        })}
      </div>
      {loading && <p className="mt-3 text-base text-muted" role="status">Buscando horarios…</p>}
    </div>
  );
}
