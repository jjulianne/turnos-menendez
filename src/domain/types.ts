/** Tipos de dominio. Fechas ISO `YYYY-MM-DD`, horas `HH:mm` (24 h), zona America/Argentina/Buenos_Aires. */

export type ISODate = string;   // 2026-12-09
export type HHmm = string;      // 09:30
export type UUID = string;

export const APPOINTMENT_STATUSES = ['pending', 'confirmed', 'cancelled', 'completed', 'no_show'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export type AppointmentSource = 'web' | 'admin';

export interface TimeRange { start: HHmm; end: HHmm }

export interface Appointment {
  appointmentId: UUID;
  createdAt: string;
  updatedAt: string;
  date: ISODate;
  startTime: HHmm;
  endTime: HHmm;
  patientName: string;
  phone: string;
  email?: string;
  serviceId: UUID;
  serviceNameSnapshot: string;
  coverageId: UUID;
  coverageNameSnapshot: string;
  status: AppointmentStatus;
  source: AppointmentSource;
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  adminNotes?: string;
  archived: boolean;
  /** El paciente confirmó su asistencia desde el recordatorio (no es lo mismo que `status: confirmed`, que lo decide la licenciada). */
  attendanceConfirmedAt?: string;
  /** Solo lo ve el panel; nunca se expone en la web pública. Vacío en turnos anteriores a que se pidiera. */
  patientDni?: string;
}

export interface Service {
  serviceId: UUID;
  name: string;
  publicDescription: string;
  durationMinutes?: number; // si difiere del default
  active: boolean;
  order: number;
}

export interface Coverage {
  coverageId: UUID;
  name: string;
  active: boolean;
  order: number;
}

/** weekday: 0 = domingo … 6 = sábado */
export interface WeeklyRule { weekday: number; enabled: boolean; ranges: TimeRange[]; breaks: TimeRange[] }

export type ExceptionType = 'closed' | 'special_hours' | 'blocked';
export interface DateException {
  exceptionId: UUID;
  /** Primer día del período. */
  date: ISODate;
  /** Último día (inclusive). Igual a `date` si es un solo día. */
  endDate: ISODate;
  type: ExceptionType;
  ranges: TimeRange[];
  reason?: string;
  publicReason?: boolean;
}

export interface ClinicSettings {
  professionalName: string;
  specialty: string;
  address: string;
  logisticsNote?: string;
  timezone: string;
  slotMinutes: number;          // default 60
  bufferMinutes: number;
  minNoticeHours: number;
  horizonDays: number;          // 30 / 60 / 90
  allowSameDay: boolean;
  autoConfirm: boolean;
  patientCancellationEnabled: boolean;
  patientCancellationLimitHours: number;
  collectEmail: boolean;
  confirmationText?: string;
  cancellationText?: string;
  contactPhone?: string;        // opcional: no se inventa
  contactEmail?: string;
}

export interface PublicConfig {
  settings: Pick<ClinicSettings,
    'professionalName' | 'specialty' | 'address' | 'logisticsNote' | 'timezone' | 'horizonDays' |
    'collectEmail' | 'autoConfirm' | 'patientCancellationEnabled' | 'patientCancellationLimitHours' |
    'confirmationText' | 'cancellationText' | 'contactPhone' | 'contactEmail'>;
  services: Service[];   // solo activos
  coverages: Coverage[]; // solo activas
  /** Días de atención según el horario semanal (0 = domingo … 6 = sábado). */
  openWeekdays?: number[];
}

/** Slot público: jamás incluye datos de pacientes. */
export interface Slot { date: ISODate; startTime: HHmm; endTime: HHmm }

/** Resultado de reservar. El token de cancelación se entrega una sola vez. */
export interface BookingResult {
  appointment: PublicAppointment;
  cancelToken?: string;
  replayed?: boolean;
}

/** Vista pública mínima de un turno: sin datos del paciente. */
export interface PublicAppointment {
  date: ISODate; startTime: HHmm; endTime: HHmm; serviceName: string; coverageName: string; status: AppointmentStatus;
}

export interface CancellationInfo {
  found: boolean;
  appointment?: PublicAppointment;
  canCancel?: boolean;
  reason?: string;
  limitHours?: number;
}

/** Paciente = turnos agrupados por DNI. «Vino» = turno en estado Atendido. */
export interface Patient {
  dni: string;
  name: string;
  phone: string;
  email: string;
  coverage: string;
  total: number;
  attended: number;
  noShow: number;
  cancelled: number;
  upcoming: number;
  firstAttended: string;
  lastAttended: string;
  nextDate: string;
  nextTime: string;
  lastDate: string;
  history: { date: string; startTime: string; status: AppointmentStatus; service: string; coverage: string }[];
}

export interface ConfirmationInfo {
  found: boolean;
  appointment?: PublicAppointment;
  alreadyConfirmed?: boolean;
  canConfirm?: boolean;
  reason?: string;
  canCancel?: boolean;
}

/** Estado de correos y Calendar, solo lectura, para el panel. */
export interface NotificationsStatus {
  mode: 'off' | 'live';
  senderEmail: string;
  replyTo: string;
  testMode: boolean;
  calendar: 'disabled' | 'primary' | 'custom' | 'blocked';
  mailQuotaRemaining: number | null;
  counts: { calendarPending: number; calendarError: number; confirmationError: number; reminderError: number; indeterminate: number };
  warnings: string[];
}

export interface Dashboard {
  today: Appointment[];
  pending: Appointment[];
  counts: { pending: number; next7Days: number; today: number };
  today_date: ISODate;
}
