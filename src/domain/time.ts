/** Utilidades de hora sin dependencias. La zona IANA se aplica en servidor; acá solo aritmética HH:mm. */
export const toMinutes = (t: string): number => {
  const [h, m] = t.split(':').map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) throw new Error(`Hora inválida: ${t}`);
  return h * 60 + m;
};

export const fromMinutes = (n: number): string =>
  `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/** Dos rangos [a1,a2) y [b1,b2) se solapan si cada uno empieza antes de que termine el otro. */
export const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }): boolean =>
  toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);

export const formatDateAR = (iso: string): string => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const TZ = 'America/Argentina/Buenos_Aires';

/** Fecha de hoy (YYYY-MM-DD) en Buenos Aires, sin importar la zona del dispositivo. */
export const todayAR = (): string => new Date().toLocaleDateString('en-CA', { timeZone: TZ });

const parts = (iso: string): [number, number, number] => {
  const [y, m, d] = iso.split('-').map(Number);
  return [y as number, m as number, d as number];
};

export const addDaysISO = (iso: string, n: number): string => {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** 0 = domingo … 6 = sábado */
export const weekdayOf = (iso: string): number => {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

export const daysInMonth = (year: number, month1: number): number => new Date(Date.UTC(year, month1, 0)).getUTCDate();

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const WEEKDAY_SHORT = ['L', 'M', 'M', 'J', 'V', 'S', 'D']; // semana argentina: empieza en lunes
export const monthName = (month1: number): string => MONTHS[month1 - 1] as string;

/** "miércoles 16 de diciembre de 2026" */
export const formatLongDate = (iso: string): string => {
  const [y, m, d] = parts(iso);
  return `${DAYS[weekdayOf(iso)]} ${d} de ${MONTHS[m - 1]} de ${y}`;
};

/** "mié 16/12" */
export const formatShortDate = (iso: string): string => {
  const [, m, d] = parts(iso);
  return `${(DAYS[weekdayOf(iso)] as string).slice(0, 3)} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
};

export const WEEKDAY_NAMES = DAYS;

/** Lunes de la semana de `iso` (la semana argentina empieza en lunes). */
export const mondayOf = (iso: string): string => addDaysISO(iso, -((weekdayOf(iso) + 6) % 7));

/** "mié 23/12" → "23" y "miércoles" por separado, para encabezados de columna. */
export const dayNumber = (iso: string): number => parts(iso)[2];

/** Cuánto hace que ocurrió algo (por ejemplo, que se pidió el turno): "hoy", "ayer", "hace 7 días", "hace 3 semanas"… */
export const agoLabel = (isoTimestamp: string, today = todayAR()): string => {
  const created = new Date(isoTimestamp);
  if (Number.isNaN(created.getTime())) return '';
  const d = Math.round((Date.UTC(...parts(today).map((n, i) => (i === 1 ? n - 1 : n)) as [number, number, number]) - Date.UTC(...parts(created.toLocaleDateString('en-CA', { timeZone: TZ })).map((n, i) => (i === 1 ? n - 1 : n)) as [number, number, number])) / 86400000);
  if (d <= 0) return 'hoy';
  if (d === 1) return 'ayer';
  if (d < 14) return `hace ${d} días`;
  if (d < 60) return `hace ${Math.floor(d / 7)} semanas`;
  return `hace ${Math.floor(d / 30)} meses`;
};
