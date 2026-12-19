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
