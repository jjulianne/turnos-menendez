import type {
  Appointment, BookingResult, Patient, CancellationInfo, ClinicSettings, ConfirmationInfo, Coverage, DateException, Dashboard, NotificationsStatus, PublicConfig, Service, Slot, WeeklyRule,
} from '@/domain/types';

/** El navegador solo habla con el Worker/BFF (`/api/*`). Nunca con Apps Script ni con secretos. */
export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

const MESSAGES: Record<string, string> = {
  slot_unavailable: 'Ese horario acaba de ocuparse. Elegí otro, por favor.',
  too_many_bookings: 'Ya tenés dos turnos vigentes con este teléfono. Para otro, comunicate con el consultorio.',
  invalid_name: 'Revisá el nombre y apellido.',
  invalid_phone: 'Revisá el teléfono: usá solo números, espacios, + y guiones.',
  invalid_dni: 'Revisá el DNI: tienen que ser 7 u 8 números.',
  invalid_email: 'Revisá el correo electrónico.',
  rate_limited: 'Hiciste muchos intentos seguidos. Esperá unos minutos y volvé a probar.',
  invalid_credentials: 'Correo o clave incorrectos.',
  not_configured: 'El servicio todavía no está configurado.',
  unauthorized: 'Tu sesión venció. Ingresá de nuevo.',
  too_late: 'Ya pasó el plazo para cancelar online. Comunicate con el consultorio.',
  cancellation_disabled: 'La cancelación online no está habilitada. Comunicate con el consultorio.',
  not_cancellable: 'Este turno ya no puede cancelarse.',
  not_confirmable: 'Este turno ya no admite confirmación de asistencia.',
  not_found: 'No encontramos lo que buscabas.',
  invalid_transition: 'Ese cambio de estado no está permitido.',
  invalid_ranges: 'Revisá los horarios: el inicio debe ser anterior al fin.',
  overlapping_ranges: 'Hay franjas horarias que se pisan entre sí.',
  invalid_setting: 'Alguno de los valores está fuera de rango.',
  busy: 'El sistema está ocupado. Probá de nuevo en un momento.',
};

export const errorMessage = (e: unknown, fallback = 'No pudimos completar la operación. Probá de nuevo.'): string =>
  e instanceof ApiError ? MESSAGES[e.code] ?? fallback : fallback;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...init });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, body.error ?? 'error');
  }
  return (await res.json()) as T;
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const publicApi = {
  getConfig: () => request<PublicConfig>('/public/config'),
  getSlots: (serviceId: string, from: string, to: string) =>
    request<Slot[]>(`/public/slots?serviceId=${encodeURIComponent(serviceId)}&from=${from}&to=${to}`),
  book: (data: Record<string, unknown>) => post<BookingResult>('/public/appointments', data),
  cancelInfo: (token: string) => post<CancellationInfo>('/public/cancel-info', { token }),
  cancel: (token: string) => post<{ ok: true }>('/public/cancel', { token }),
  confirmInfo: (token: string) => post<ConfirmationInfo>('/public/confirm-info', { token }),
  confirm: (token: string) => post<{ ok: true; alreadyConfirmed: boolean }>('/public/confirm', { token }),
};

const rpc = <T>(action: string, payload: Record<string, unknown> = {}) => post<T>(`/admin/rpc/${action}`, payload);

export const adminApi = {
  login: (email: string, password: string) => post<{ ok: true }>('/admin/login', { email, password }),
  logout: () => post<{ ok: true }>('/admin/logout', {}),
  session: () => request<{ authenticated: boolean; user?: string }>('/admin/session'),
  dashboard: () => rpc<Dashboard>('adminDashboard'),
  appointments: (f: { from?: string; to?: string; status?: string; q?: string; includeArchived?: boolean }) => rpc<{ appointments: Appointment[] }>('adminListAppointments', f),
  createAppointment: (d: Record<string, unknown>) => rpc<{ appointment: Appointment }>('adminCreateAppointment', d),
  updateAppointment: (d: { appointmentId: string; status?: string; adminNotes?: string; cancellationReason?: string; archived?: boolean; patientDni?: string }) =>
    rpc<{ appointment: Appointment }>('adminUpdateAppointment', d),
  reschedule: (d: { appointmentId: string; date: string; startTime: string; override?: boolean }) => rpc<{ appointment: Appointment }>('adminReschedule', d),
  availability: () => rpc<{ rules: WeeklyRule[]; exceptions: DateException[] }>('adminGetAvailability'),
  saveAvailability: (rules: WeeklyRule[]) => rpc<{ ok: true }>('adminSaveAvailability', { rules }),
  saveException: (exception: Partial<DateException>) => rpc<{ exception: DateException; affectedAppointments: number }>('adminSaveException', { exception }),
  deleteException: (exceptionId: string) => rpc<{ ok: true }>('adminDeleteException', { exceptionId }),
  catalog: () => rpc<{ services: Service[]; coverages: Coverage[] }>('adminGetCatalog'),
  saveService: (service: Partial<Service>) => rpc<{ service: Service }>('adminSaveService', { service }),
  saveCoverage: (coverage: Partial<Coverage>) => rpc<{ coverage: Coverage }>('adminSaveCoverage', { coverage }),
  settings: () => rpc<{ settings: ClinicSettings }>('adminGetSettings'),
  saveSettings: (settings: Partial<ClinicSettings>) => rpc<{ settings: ClinicSettings }>('adminSaveSettings', { settings }),
  notificationsStatus: () => rpc<NotificationsStatus>('adminNotificationsStatus'),
  patients: () => rpc<{ patients: Patient[]; withoutDni: number }>('adminListPatients'),
  slotsFor: (serviceId: string, date: string, excludeId?: string) => rpc<Slot[]>('adminGetSlots', { serviceId, date, excludeId }),
};
