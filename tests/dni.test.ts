import { describe, expect, it } from 'vitest';
import { dniDigits, formatDni, isValidDni } from '../src/lib/dni';
import { agoLabel, mondayOf } from '../src/domain/time';

describe('DNI', () => {
  it.each([['30111222', '30.111.222'], ['30.111.222', '30.111.222'], ['30 111 222', '30.111.222'], ['5111222', '5.111.222'], ['12', '12'], ['1234', '1.234'], ['', '']])('formatea %s → %s', (raw, out) => expect(formatDni(raw)).toBe(out));
  it('no pasa de 8 cifras al escribir', () => expect(formatDni('301112229999')).toBe('30.111.222'));
  it('ignora letras y símbolos', () => { expect(dniDigits('DNI 30.111.222-A')).toBe('30111222'); expect(formatDni('ab12cd')).toBe('12'); });
  it('valida 7 u 8 cifras', () => {
    for (const ok of ['30111222', '30.111.222', '5111222']) expect(isValidDni(ok), ok).toBe(true);
    for (const bad of ['', '123456', '123456789', 'abcdefgh', '1.234']) expect(isValidDni(bad), bad).toBe(false);
  });
});

describe('fechas del panel', () => {
  it('lunes de la semana', () => {
    expect(mondayOf('2026-12-14')).toBe('2026-12-14'); // lunes
    expect(mondayOf('2026-12-16')).toBe('2026-12-14'); // miércoles
    expect(mondayOf('2026-12-20')).toBe('2026-12-14'); // domingo
    expect(mondayOf('2026-12-21')).toBe('2026-12-21');
  });
  it('hace cuánto se pidió el turno', () => {
    const t = '2026-12-23';
    expect(agoLabel('2026-12-23T15:00:00.000Z', t)).toBe('hoy');
    expect(agoLabel('2026-12-22T15:00:00.000Z', t)).toBe('ayer');
    expect(agoLabel('2026-12-16T15:00:00.000Z', t)).toBe('hace 7 días');
    expect(agoLabel('2026-12-02T15:00:00.000Z', t)).toBe('hace 3 semanas');
    expect(agoLabel('2026-09-10T15:00:00.000Z', t)).toBe('hace 3 meses');
    expect(agoLabel('basura', t)).toBe('');
  });
  it('usa el día de Buenos Aires, no el UTC', () => {
    // 01:00 UTC del 23 = 22:00 del 22 en Buenos Aires.
    expect(agoLabel('2026-12-23T01:00:00.000Z', '2026-12-23')).toBe('ayer');
  });
});
