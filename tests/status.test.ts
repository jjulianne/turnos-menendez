import { describe, expect, it } from 'vitest';
import { canTransition, occupiesSlot } from '@/domain/status';
import { overlaps, toMinutes, fromMinutes } from '@/domain/time';

describe('transiciones de estado', () => {
  it('permite confirmar y cancelar un pendiente', () => {
    expect(canTransition('pending', 'confirmed')).toBe(true);
    expect(canTransition('pending', 'cancelled')).toBe(true);
  });
  it('no reabre turnos cancelados ni completados', () => {
    expect(canTransition('cancelled', 'confirmed')).toBe(false);
    expect(canTransition('completed', 'cancelled')).toBe(false);
  });
  it('un turno cancelado no ocupa el horario', () => {
    expect(occupiesSlot('cancelled')).toBe(false);
    expect(occupiesSlot('confirmed')).toBe(true);
  });
});

describe('horas', () => {
  it('convierte ida y vuelta', () => expect(fromMinutes(toMinutes('09:30'))).toBe('09:30'));
  it('detecta solapamientos y respeta bordes contiguos', () => {
    expect(overlaps({ start: '09:00', end: '10:00' }, { start: '09:30', end: '10:30' })).toBe(true);
    expect(overlaps({ start: '09:00', end: '10:00' }, { start: '10:00', end: '11:00' })).toBe(false);
  });
});
