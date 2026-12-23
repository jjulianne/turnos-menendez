import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Mail, Phone } from 'lucide-react';
import WhatsAppIcon from '@/components/WhatsAppIcon';
import { whatsappUrl } from '@/lib/contact';
import { formatDni, isValidDni } from '@/lib/dni';
import type { Appointment } from '@/domain/types';
import { canTransition } from '@/domain/status';
import { agoLabel, formatShortDate, todayAR } from '@/domain/time';
import { adminApi, errorMessage } from '@/services/api';
import { StatusBadge, selectCls, useToast } from './common';
import { inputCls } from '@/components/ui';

/**
 * Turno como fila: hora, paciente (DNI y WhatsApp), cobertura y estado. Las acciones del día a día
 * (confirmar, atendido, no asistió) están a la vista; el resto se abre tocando la fila.
 */
export default function AppointmentCard({ a, showDate, defaultOpen }: { a: Appointment; showDate?: boolean; defaultOpen?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(!!defaultOpen);
  const [panel, setPanel] = useState<'none' | 'cancel' | 'reschedule' | 'notes' | 'dni'>('none');
  const refresh = () => {
    for (const k of ['admin-appts', 'admin-month', 'admin-dashboard', 'admin-patients']) void qc.invalidateQueries({ queryKey: [k] });
  };
  const update = useMutation({
    mutationFn: (d: Parameters<typeof adminApi.updateAppointment>[0]) => adminApi.updateAppointment(d),
    onSuccess: () => { refresh(); setPanel('none'); toast({ kind: 'ok', text: 'Cambios guardados.' }); },
    onError: (e) => toast({ kind: 'error', text: errorMessage(e) }),
  });
  const set = (status: string) => update.mutate({ appointmentId: a.appointmentId, status });
  const active = a.status === 'pending' || a.status === 'confirmed';
  const gone = a.status === 'cancelled';
  const wa = whatsappUrl(a.phone);
  const quick = canTransition(a.status, 'confirmed') || canTransition(a.status, 'completed') || canTransition(a.status, 'no_show');
  const toggle = (p: typeof panel) => setPanel(panel === p ? 'none' : p);

  return (
    <article className={`overflow-hidden rounded-card border bg-surface shadow-paper transition-colors ${a.status === 'pending' ? 'border-ochre-line' : 'border-line/70'} ${gone ? 'opacity-75' : ''}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 p-4 text-left hover:bg-paper/60 md:grid-cols-[84px_minmax(0,1.5fr)_minmax(0,1fr)_auto] md:items-center">
        <span className="row-span-2 self-start md:row-span-1 md:self-center">
          <span className={`block font-mono text-xl font-semibold ${gone ? 'text-muted line-through' : 'text-petrol-dark'}`}>{a.startTime}</span>
          <span className="block text-xs text-muted">{showDate ? formatShortDate(a.date) : agoLabel(a.createdAt) && `pidió ${agoLabel(a.createdAt)}`}</span>
        </span>
        <span className="min-w-0">
          <span className={`block truncate text-lg font-semibold ${gone ? 'text-muted line-through' : ''}`}>{a.patientName}</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted">
            {a.patientDni ? <span>DNI {formatDni(a.patientDni)}</span> : <span className="font-medium text-ochre">Sin DNI</span>}
            <span className="inline-flex items-center gap-1"><WhatsAppIcon className="h-3.5 w-3.5 text-[#1EA952]" />{a.phone}</span>
          </span>
        </span>
        <span className="col-start-2 min-w-0 md:col-start-auto">
          <span className="block truncate font-medium">{a.coverageNameSnapshot}</span>
          <span className="block truncate text-sm text-muted">{a.serviceNameSnapshot}</span>
        </span>
        <span className="col-span-2 flex items-center justify-between gap-3 md:col-span-1 md:justify-end">
          <span className="flex items-center gap-2">
            {a.attendanceConfirmedAt && active && <span title="El paciente confirmó su asistencia" className="inline-flex items-center gap-1 rounded-full bg-sage-soft px-2 py-0.5 text-xs font-semibold text-sage-deep"><Check className="h-3.5 w-3.5" aria-hidden />Asistirá</span>}
            <StatusBadge status={a.status} />
          </span>
          <ChevronDown className={`h-5 w-5 text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </span>
      </button>

      {quick && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line/60 bg-paper/50 px-4 py-2.5">
          {canTransition(a.status, 'confirmed') && <button className="btn-primary !min-h-[42px] !px-5" disabled={update.isPending} onClick={() => set('confirmed')}>Confirmar turno</button>}
          {canTransition(a.status, 'completed') && <button className="btn-primary !min-h-[42px] !px-5" disabled={update.isPending} onClick={() => set('completed')}>Vino (atendido)</button>}
          {canTransition(a.status, 'no_show') && <button className="btn-quiet !min-h-[42px] !px-5" disabled={update.isPending} onClick={() => set('no_show')}>No vino</button>}
          {!open && <button type="button" className="ml-auto text-sm font-semibold text-petrol underline underline-offset-4" onClick={() => setOpen(true)}>Más opciones</button>}
        </div>
      )}

      {open && (
        <div className="space-y-3 border-t border-line/60 p-4">
          <p className="flex flex-wrap gap-x-5 gap-y-2">
            {wa && <a className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#E3F6EA] px-4 font-semibold text-[#14733A] hover:bg-[#D2F0DD]" href={wa} target="_blank" rel="noreferrer"><WhatsAppIcon className="h-5 w-5" />Escribir por WhatsApp</a>}
            <a className="inline-flex min-h-[40px] items-center gap-1.5 text-petrol underline underline-offset-4" href={`tel:${a.phone.replace(/[^+\d]/g, '')}`}><Phone className="h-4 w-4" aria-hidden />{a.phone}</a>
            {a.email && <a className="inline-flex min-h-[40px] items-center gap-1.5 break-all text-petrol underline underline-offset-4" href={`mailto:${a.email}`}><Mail className="h-4 w-4" aria-hidden />{a.email}</a>}
          </p>
          <p className="text-sm text-muted">
            {a.source === 'admin' ? 'Cargado por la licenciada.' : 'Pedido desde la web.'}{' '}
            {a.patientDni ? <button type="button" className="underline underline-offset-4" onClick={() => toggle('dni')}>Corregir DNI</button> : <button type="button" className="font-semibold text-petrol underline underline-offset-4" onClick={() => toggle('dni')}>Agregar DNI</button>}
          </p>
          {a.attendanceConfirmedAt && active && <p className="text-sm font-medium text-sage-deep">El paciente confirmó su asistencia desde el recordatorio.</p>}
          {a.adminNotes && <p className="rounded-lg bg-paper p-2 text-sm">Nota: {a.adminNotes}</p>}
          {gone && <p className="text-sm text-muted">Cancelado por {a.cancelledBy === 'patient' ? 'el paciente' : 'la licenciada'}{a.cancellationReason ? `: ${a.cancellationReason}` : ''}</p>}
          <div className="flex flex-wrap gap-2">
            {active && <button className="btn-quiet !min-h-[40px]" onClick={() => toggle('reschedule')} aria-expanded={panel === 'reschedule'}>Reprogramar</button>}
            {active && <button className="btn-quiet !min-h-[40px] !text-alert" onClick={() => toggle('cancel')} aria-expanded={panel === 'cancel'}>Cancelar turno</button>}
            <button className="btn-quiet !min-h-[40px]" onClick={() => toggle('notes')} aria-expanded={panel === 'notes'}>Nota</button>
            {!a.archived && !active && <button className="btn-quiet !min-h-[40px]" disabled={update.isPending} onClick={() => update.mutate({ appointmentId: a.appointmentId, archived: true })}>Archivar</button>}
          </div>
          {panel === 'cancel' && <CancelPanel onConfirm={(reason) => update.mutate({ appointmentId: a.appointmentId, status: 'cancelled', cancellationReason: reason })} pending={update.isPending} />}
          {panel === 'notes' && <NotesPanel initial={a.adminNotes ?? ''} onSave={(t) => update.mutate({ appointmentId: a.appointmentId, adminNotes: t })} pending={update.isPending} />}
          {panel === 'dni' && <DniPanel initial={a.patientDni ?? ''} onSave={(d) => update.mutate({ appointmentId: a.appointmentId, patientDni: d })} pending={update.isPending} />}
          {panel === 'reschedule' && <ReschedulePanel a={a} onDone={() => { refresh(); setPanel('none'); toast({ kind: 'ok', text: 'Turno reprogramado.' }); }} />}
        </div>
      )}
    </article>
  );
}

function DniPanel({ initial, onSave, pending }: { initial: string; onSave: (dni: string) => void; pending: boolean }) {
  const [v, setV] = useState(formatDni(initial));
  const [touched, setTouched] = useState(false);
  const bad = touched && !isValidDni(v);
  return (
    <div className="space-y-2 rounded-lg bg-paper p-3">
      <label className="block font-medium" htmlFor="dn">DNI del paciente</label>
      <input id="dn" inputMode="numeric" autoComplete="off" placeholder="30.111.222" className={inputCls} value={v} onChange={(e) => setV(formatDni(e.target.value))} aria-invalid={bad} />
      {bad && <p role="alert" className="text-sm font-medium text-alert">Ingresá 7 u 8 números.</p>}
      <p className="text-sm text-muted">Con el DNI, los turnos de la misma persona se agrupan en «Pacientes».</p>
      <button className="btn-primary" disabled={pending} onClick={() => { setTouched(true); if (isValidDni(v)) onSave(v); }}>Guardar DNI</button>
    </div>
  );
}

function CancelPanel({ onConfirm, pending }: { onConfirm: (reason: string) => void; pending: boolean }) {
  const [reason, setReason] = useState('');
  return (
    <div className="space-y-2 rounded-lg bg-paper p-3">
      <label className="block font-medium" htmlFor="cr">Motivo (opcional, queda registrado)</label>
      <input id="cr" className={inputCls} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      <p className="text-sm text-muted">El horario quedará libre. Esto no se puede deshacer.</p>
      <button className="btn bg-alert text-white" disabled={pending} onClick={() => onConfirm(reason)}>Confirmar cancelación</button>
    </div>
  );
}

function NotesPanel({ initial, onSave, pending }: { initial: string; onSave: (t: string) => void; pending: boolean }) {
  const [t, setT] = useState(initial);
  return (
    <div className="space-y-2 rounded-lg bg-paper p-3">
      <label className="block font-medium" htmlFor="nt">Nota interna (no es historia clínica)</label>
      <textarea id="nt" className={`${inputCls} min-h-[80px]`} maxLength={500} value={t} onChange={(e) => setT(e.target.value)} />
      <button className="btn-primary" disabled={pending} onClick={() => onSave(t)}>Guardar nota</button>
    </div>
  );
}

function ReschedulePanel({ a, onDone }: { a: Appointment; onDone: () => void }) {
  const toast = useToast();
  const [date, setDate] = useState(a.date >= todayAR() ? a.date : todayAR());
  const [time, setTime] = useState('');
  const [manual, setManual] = useState(false);
  const slots = useQuery({ queryKey: ['admin-slots', a.serviceId, date, a.appointmentId], queryFn: () => adminApi.slotsFor(a.serviceId, date, a.appointmentId), enabled: !!date });
  const move = useMutation({
    mutationFn: () => adminApi.reschedule({ appointmentId: a.appointmentId, date, startTime: time, override: manual }),
    onSuccess: onDone,
    onError: (e) => toast({ kind: 'error', text: errorMessage(e) }),
  });
  return (
    <div className="space-y-3 rounded-lg bg-paper p-3">
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="block font-medium" htmlFor="rd">Nueva fecha</label><input id="rd" type="date" className={inputCls} value={date} min={todayAR()} onChange={(e) => { setDate(e.target.value); setTime(''); }} /></div>
        {!manual && (
          <div>
            <label className="block font-medium" htmlFor="rt">Horario libre</label>
            <select id="rt" className={`${selectCls} !min-h-[56px]`} value={time} onChange={(e) => setTime(e.target.value)}>
              <option value="">{slots.isLoading ? 'Cargando…' : (slots.data?.length ? 'Elegí un horario' : 'Sin horarios libres')}</option>
              {slots.data?.map((s) => <option key={s.startTime} value={s.startTime}>{s.startTime}</option>)}
            </select>
          </div>
        )}
        {manual && <div><label className="block font-medium" htmlFor="rm">Hora</label><input id="rm" type="time" className={inputCls} value={time} onChange={(e) => setTime(e.target.value)} /></div>}
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={manual} onChange={(e) => { setManual(e.target.checked); setTime(''); }} />Elegir una hora fuera del horario de atención (solo se evita pisar otro turno)</label>
      <button className="btn-primary" disabled={!time || move.isPending} onClick={() => move.mutate()}>{move.isPending ? 'Moviendo…' : 'Reprogramar'}</button>
    </div>
  );
}
