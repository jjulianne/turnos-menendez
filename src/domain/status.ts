import type { AppointmentStatus } from './types';

/** Transiciones permitidas. `completed` y `cancelled` son finales: no reabren ni liberan retroactivamente. */
const TRANSITIONS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['cancelled', 'completed', 'no_show'],
  cancelled: [],
  completed: [],
  no_show: [],
};

export const canTransition = (from: AppointmentStatus, to: AppointmentStatus): boolean =>
  TRANSITIONS[from].includes(to);

/** Solo estos estados ocupan el horario. Cancelado y no_show liberan; completed ya pasó. */
const OCCUPYING: readonly AppointmentStatus[] = ['pending', 'confirmed', 'completed'];
export const occupiesSlot = (s: AppointmentStatus): boolean => OCCUPYING.includes(s);

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  cancelled: 'Cancelado',
  completed: 'Atendido',
  no_show: 'No asistió',
};
