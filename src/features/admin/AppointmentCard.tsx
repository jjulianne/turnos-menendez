import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, MessageCircle, Phone } from 'lucide-react';
import { whatsappUrl } from '@/lib/contact';
import type { Appointment } from '@/domain/types';
import { canTransition } from '@/domain/status';
import { formatLongDate, todayAR } from '@/domain/time';
import { adminApi, errorMessage } from '@/services/api';
import { StatusBadge, selectCls, useToast } from './common';
import { inputCls } from '@/components/ui';

/** Tarjeta de turno con las acciones de gestión. */
export default function AppointmentCard({ a, showDate }: { a: Appointment; showDate?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [panel, setPanel] = useState<'none' | 'cancel' | 'reschedule' | 'notes'>('none');
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin-appts'] }); void qc.invalidateQueries({ queryKey: ['admin-dashboard'] }); };
  const update = useMutation({
    mutationFn: (d: Parameters<typeof adminApi.updateAppointment>[0]) => adminApi.updateAppointment(d),
    onSuccess: () => { refresh(); setPanel('none'); toast({ kind: 'ok', text: 'Cambios guardados.' }); },
    onError: (e) => toast({ kind: 'error', text: errorMessage(e) }),
  });
  const set = (status: string) => update.mutate({ appointmentId: a.appointmentId, status });
  const active = a.status === 'pending' || a.status === 'confirmed';

  return (
    <article className={`rounded-card border border-line/70 bg-surface p-4 shadow-paper sm:p-5 ${a.status === 'cancelled' ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xl font-semibold">{showDate && <span className="font-normal text-muted">{formatLongDate(a.date)} · </span>}<span className="font-mono text-petrol-dark">{a.startTime}</span> · {a.patientName}</p>
          <p className="text-muted">{a.serviceNameSnapshot} · {a.coverageNameSnapshot}{a.source === 'admin' ? ' · cargado por la licenciada' : ''}</p>
        </div>
        <StatusBadge status={a.status} />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
        <a className="inline-flex items-center gap-1.5 text-petrol underline" href={`tel:${a.phone.replace(/[^+\d]/g, '')}`}><Phone className="h-4 w-4" aria-hidden />{a.phone}</a>
        {whatsappUrl(a.phone) && <a className="inline-flex items-center gap-1.5 text-petrol underline" href={whatsappUrl(a.phone)} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4" aria-hidden />WhatsApp</a>}
        {a.email && <a className="inline-flex items-center gap-1.5 text-petrol underline" href={`mailto:${a.email}`}><Mail className="h-4 w-4" aria-hidden />{a.email}</a>}
      </p>
      {a.attendanceConfirmedAt && active && <p className="mt-2 text-sm font-medium text-sage-deep">El paciente confirmó su asistencia.</p>}
      {a.adminNotes && <p className="mt-2 rounded bg-paper p-2 text-sm">Nota: {a.adminNotes}</p>}
      {a.status === 'cancelled' && <p className="mt-2 text-sm text-muted">Cancelado por {a.cancelledBy === 'patient' ? 'el paciente' : 'la licenciada'}{a.cancellationReason ? `: ${a.cancellationReason}` : ''}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {canTransition(a.status, 'confirmed') && <button className="btn-primary !min-h-[40px]" disabled={update.isPending} onClick={() => set('confirmed')}>Confirmar</button>}
        {canTransition(a.status, 'completed') && <button className="btn-quiet !min-h-[40px]" disabled={update.isPending} onClick={() => set('completed')}>Atendido</button>}
        {canTransition(a.status, 'no_show') && <button className="btn-quiet !min-h-[40px]" disabled={update.isPending} onClick={() => set('no_show')}>No asistió</button>}
        {active && <button className="btn-quiet !min-h-[40px]" onClick={() => setPanel(panel === 'reschedule' ? 'none' : 'reschedule')} aria-expanded={panel === 'reschedule'}>Reprogramar</button>}
        {active && <button className="btn-quiet !min-h-[40px] !text-alert" onClick={() => setPanel(panel === 'cancel' ? 'none' : 'cancel')} aria-expanded={panel === 'cancel'}>Cancelar turno</button>}
        <button className="btn-quiet !min-h-[40px]" onClick={() => setPanel(panel === 'notes' ? 'none' : 'notes')} aria-expanded={panel === 'notes'}>Nota</button>
        {!a.archived && !active && <button className="btn-quiet !min-h-[40px]" disabled={update.isPending} onClick={() => update.mutate({ appointmentId: a.appointmentId, archived: true })}>Archivar</button>}
      </div>

      {panel === 'cancel' && <CancelPanel onConfirm={(reason) => update.mutate({ appointmentId: a.appointmentId, status: 'cancelled', cancellationReason: reason })} pending={update.isPending} />}
      {panel === 'notes' && <NotesPanel initial={a.adminNotes ?? ''} onSave={(t) => update.mutate({ appointmentId: a.appointmentId, adminNotes: t })} pending={update.isPending} />}
      {panel === 'reschedule' && <ReschedulePanel a={a} onDone={() => { refresh(); setPanel('none'); toast({ kind: 'ok', text: 'Turno reprogramado.' }); }} />}
    </article>
  );
}

function CancelPanel({ onConfirm, pending }: { onConfirm: (reason: string) => void; pending: boolean }) {
  const [reason, setReason] = useState('');
  return (
    <div className="mt-3 space-y-2 rounded-lg bg-paper p-3">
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
    <div className="mt-3 space-y-2 rounded-lg bg-paper p-3">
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
    <div className="mt-3 space-y-3 rounded-lg bg-paper p-3">
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="block font-medium" htmlFor="rd">Nueva fecha</label><input id="rd" type="date" className={inputCls} value={date} min={todayAR()} onChange={(e) => { setDate(e.target.value); setTime(''); }} /></div>
        {!manual && (
          <div>
            <label className="block font-medium" htmlFor="rt">Horario libre</label>
            <select id="rt" className={selectCls} value={time} onChange={(e) => setTime(e.target.value)}>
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
