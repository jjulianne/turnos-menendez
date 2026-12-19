import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, errorMessage } from '@/services/api';
import type { ClinicSettings } from '@/domain/types';
import { Field, inputCls } from '@/components/ui';
import { Card, useToast } from './common';

type S = Omit<ClinicSettings, 'timezone'> & { timezone?: string };

export default function SettingsPage() {
  const q = useQuery({ queryKey: ['admin-settings'], queryFn: adminApi.settings });
  return (
    <div className="space-y-6">
      <h1 className="text-3xl">Ajustes</h1>
      {q.isLoading && <div aria-busy="true" className="h-10 animate-pulse rounded bg-line" />}
      {q.isError && <p role="alert" className="text-alert">No pudimos cargar los ajustes.</p>}
      <NotificationsCard />
      {q.data && <Form initial={q.data.settings} />}
    </div>
  );
}

const WARNINGS: Record<string, string> = {
  missing_base_url: 'Falta configurar la dirección pública del sitio en Apps Script (PUBLIC_BASE_URL): los correos todavía no pueden salir.',
  missing_reply_to: 'Cargá un «Correo de contacto» más abajo: las respuestas de los pacientes llegan ahí. El buzón que envía los correos no se revisa.',
  cancel_limit_exceeds_reminder: 'El plazo de cancelación es mayor a 24 h: el enlace «Cancelar» del recordatorio llegará ya vencido y solo se podrá confirmar.',
  test_mode: 'Modo de prueba: todos los correos se desvían a una casilla de prueba y los eventos llevan «[PRUEBA]».',
  calendar_blocked: 'Modo de prueba sin calendario de prueba: no se está sincronizando ningún calendario.',
};

/** Solo lectura: desde qué cuenta salen los correos y eventos, y si hay algo pendiente de reintento. */
function NotificationsCard() {
  const q = useQuery({ queryKey: ['admin-notifications'], queryFn: adminApi.notificationsStatus, retry: 0 });
  const n = q.data;
  const pendingTotal = n ? n.counts.calendarPending + n.counts.calendarError + n.counts.confirmationError + n.counts.reminderError : 0;
  return (
    <Card>
      <h2 className="mb-2 text-xl">Correos y Calendar</h2>
      {q.isLoading && <div aria-busy="true" className="h-6 w-2/3 animate-pulse rounded bg-line" />}
      {q.isError && <p className="text-muted">No pudimos consultar el estado de las notificaciones.</p>}
      {n && n.mode === 'off' && <p>Las notificaciones automáticas están <strong>apagadas</strong>: las reservas no envían correos ni crean eventos de Calendar.</p>}
      {n && n.mode === 'live' && (
        <div className="space-y-2">
          <p>Los correos y los eventos de Calendar salen desde: <strong className="break-all">{n.senderEmail || 'cuenta no disponible'}</strong></p>
          <p className="text-muted">Es una cuenta de envío: nadie lee ese buzón. {n.replyTo ? <>Las respuestas de los pacientes llegan a <strong className="break-all">{n.replyTo}</strong>.</> : 'Todavía no hay un correo de contacto para recibir respuestas.'}</p>
          {n.calendar === 'primary' && <p className="text-muted">Los turnos se anotan en el calendario principal de esa cuenta (compartilo con tu correo personal para verlo en tu agenda).</p>}
          {pendingTotal > 0 && <p className="font-medium text-alert">Hay {pendingTotal} {pendingTotal === 1 ? 'operación pendiente' : 'operaciones pendientes'} de reintento (correo o Calendar). Se reintentan solas.</p>}
          {n.counts.indeterminate > 0 && <p className="text-muted">{n.counts.indeterminate} {n.counts.indeterminate === 1 ? 'envío quedó' : 'envíos quedaron'} sin confirmar y no se reenviará{n.counts.indeterminate === 1 ? '' : 'n'} para evitar duplicados.</p>}
          {n.warnings.length > 0 && <ul className="list-disc space-y-1 pl-5 text-alert">{n.warnings.map((w) => <li key={w}>{WARNINGS[w] ?? w}</li>)}</ul>}
        </div>
      )}
    </Card>
  );
}

function Form({ initial }: { initial: S }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState<S>(initial);
  const save = useMutation({
    mutationFn: () => { const { timezone: _tz, ...rest } = f; return adminApi.saveSettings(rest); },
    onSuccess: (r) => { setF(r.settings); void qc.invalidateQueries({ queryKey: ['public-config'] }); void qc.invalidateQueries({ queryKey: ['admin-settings'] }); toast({ kind: 'ok', text: 'Ajustes guardados.' }); },
    onError: (e) => toast({ kind: 'error', text: errorMessage(e) }),
  });
  const text = (k: keyof S, label: string, o: { hint?: string; area?: boolean } = {}) => (
    <Field label={label} htmlFor={`a-${k}`} hint={o.hint}>
      {o.area
        ? <textarea id={`a-${k}`} className={`${inputCls} min-h-[80px]`} value={String(f[k] ?? '')} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        : <input id={`a-${k}`} className={inputCls} value={String(f[k] ?? '')} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
    </Field>
  );
  const num = (k: keyof S, label: string, hint?: string) => (
    <Field label={label} htmlFor={`a-${k}`} hint={hint}><input id={`a-${k}`} type="number" className={inputCls} value={Number(f[k])} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} /></Field>
  );
  const bool = (k: keyof S, label: string, hint?: string) => (
    <div><label className="flex min-h-[44px] items-center gap-3 font-medium"><input type="checkbox" className="h-5 w-5" checked={Boolean(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{label}</label>{hint && <p className="text-sm text-muted">{hint}</p>}</div>
  );
  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Card><h2 className="mb-3 text-xl">Datos del consultorio</h2><div className="grid gap-4 sm:grid-cols-2">
        {text('professionalName', 'Nombre profesional')}{text('specialty', 'Especialidad')}
        <div className="sm:col-span-2">{text('address', 'Dirección')}</div>
        <div className="sm:col-span-2">{text('logisticsNote', 'Indicaciones para llegar o prepararse (opcional)', { hint: 'Se muestra en la web y al confirmar la solicitud.', area: true })}</div>
        {text('contactPhone', 'Teléfono de contacto (opcional)')}{text('contactEmail', 'Correo de contacto (opcional)')}
      </div></Card>
      <Card><h2 className="mb-3 text-xl">Turnos</h2><div className="grid gap-4 sm:grid-cols-2">
        {num('slotMinutes', 'Duración del turno (minutos)')}{num('bufferMinutes', 'Descanso entre turnos (minutos)')}
        {num('minNoticeHours', 'Anticipación mínima para reservar (horas)')}{num('horizonDays', 'Hasta cuántos días adelante se puede reservar', 'Entre 7 y 180.')}
        {bool('allowSameDay', 'Permitir reservar para el mismo día')}
        {bool('autoConfirm', 'Confirmar automáticamente', 'Si está apagado, cada solicitud queda pendiente hasta que la confirmes.')}
        {bool('collectEmail', 'Pedir correo electrónico (opcional para el paciente)')}
      </div></Card>
      <Card><h2 className="mb-3 text-xl">Cancelación por el paciente</h2><div className="grid gap-4 sm:grid-cols-2">
        {bool('patientCancellationEnabled', 'Permitir cancelar online con un enlace personal')}
        {num('patientCancellationLimitHours', 'Plazo mínimo antes del turno (horas)')}
      </div></Card>
      <Card><h2 className="mb-3 text-xl">Textos</h2><div className="grid gap-4">
        {text('confirmationText', 'Mensaje al enviar la solicitud', { area: true })}
        {text('cancellationText', 'Mensaje al cancelar (opcional)', { area: true })}
      </div></Card>
      <button className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Guardando…' : 'Guardar ajustes'}</button>
    </form>
  );
}
