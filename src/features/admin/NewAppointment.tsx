import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, errorMessage } from '@/services/api';
import { todayAR } from '@/domain/time';
import { formatDni, isValidDni } from '@/lib/dni';
import { Field, inputCls } from '@/components/ui';
import { selectCls, useToast } from './common';

/** Carga manual de un turno (la licenciada lo anota ella misma). Queda confirmado. */
export default function NewAppointment({ onDone, initialDate }: { onDone: () => void; initialDate?: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const catalog = useQuery({ queryKey: ['admin-catalog'], queryFn: adminApi.catalog });
  const [f, setF] = useState({ patientName: '', patientDni: '', phone: '', email: '', serviceId: '', coverageId: '', date: initialDate && initialDate >= todayAR() ? initialDate : todayAR(), startTime: '' });
  const [manual, setManual] = useState(false);
  const [touched, setTouched] = useState(false);
  const services = catalog.data?.services.filter((s) => s.active) ?? [];
  const coverages = catalog.data?.coverages.filter((c) => c.active) ?? [];
  const serviceId = f.serviceId || services[0]?.serviceId || '';
  const coverageId = f.coverageId || coverages[0]?.coverageId || '';
  const slots = useQuery({ queryKey: ['admin-slots', serviceId, f.date], queryFn: () => adminApi.slotsFor(serviceId, f.date), enabled: !!serviceId && !!f.date });
  const dniError = touched && !isValidDni(f.patientDni) ? 'Ingresá el DNI: 7 u 8 números.' : '';
  const save = useMutation({
    mutationFn: () => adminApi.createAppointment({ ...f, serviceId, coverageId, override: manual }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin-appts'] }); void qc.invalidateQueries({ queryKey: ['admin-month'] }); void qc.invalidateQueries({ queryKey: ['admin-dashboard'] }); void qc.invalidateQueries({ queryKey: ['admin-patients'] }); toast({ kind: 'ok', text: 'Turno cargado y confirmado.' }); onDone(); },
    onError: (e) => toast({ kind: 'error', text: errorMessage(e) }),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={(e) => { e.preventDefault(); setTouched(true); if (isValidDni(f.patientDni) && f.startTime) save.mutate(); }}>
      <Field label="Nombre y apellido" htmlFor="n-name"><input id="n-name" required minLength={3} className={inputCls} value={f.patientName} onChange={set('patientName')} autoComplete="off" /></Field>
      <Field label="DNI" htmlFor="n-dni" error={dniError}><input id="n-dni" inputMode="numeric" autoComplete="off" placeholder="30.111.222" className={inputCls} value={f.patientDni} onChange={(e) => setF({ ...f, patientDni: formatDni(e.target.value) })} aria-invalid={!!dniError} /></Field>
      <Field label="Teléfono" htmlFor="n-phone"><input id="n-phone" required type="tel" className={inputCls} value={f.phone} onChange={set('phone')} /></Field>
      <Field label="Correo (opcional)" htmlFor="n-mail"><input id="n-mail" type="email" className={inputCls} value={f.email} onChange={set('email')} /></Field>
      <Field label="Prestación" htmlFor="n-svc"><select id="n-svc" className={`${selectCls} w-full !min-h-[56px]`} value={serviceId} onChange={set('serviceId')}>{services.map((s) => <option key={s.serviceId} value={s.serviceId}>{s.name}</option>)}</select></Field>
      <Field label="Cobertura" htmlFor="n-cov"><select id="n-cov" className={`${selectCls} w-full !min-h-[56px]`} value={coverageId} onChange={set('coverageId')}>{coverages.map((c) => <option key={c.coverageId} value={c.coverageId}>{c.name}</option>)}</select></Field>
      <Field label="Fecha" htmlFor="n-date"><input id="n-date" type="date" required className={inputCls} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, startTime: '' })} /></Field>
      {manual
        ? <Field label="Hora" htmlFor="n-time"><input id="n-time" type="time" required className={inputCls} value={f.startTime} onChange={set('startTime')} /></Field>
        : <Field label="Horario libre" htmlFor="n-time"><select id="n-time" required className={`${selectCls} w-full !min-h-[56px]`} value={f.startTime} onChange={set('startTime')}><option value="">{slots.data?.length === 0 ? 'Sin horarios libres' : 'Elegí un horario'}</option>{slots.data?.map((s) => <option key={s.startTime} value={s.startTime}>{s.startTime}</option>)}</select></Field>}
      <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" className="h-5 w-5" checked={manual} onChange={(e) => { setManual(e.target.checked); setF({ ...f, startTime: '' }); }} />Elegir una hora fuera del horario de atención</label>
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={save.isPending || !f.startTime}>{save.isPending ? 'Guardando…' : 'Guardar turno'}</button>
        <button type="button" className="btn-quiet" onClick={onDone}>Cancelar</button>
      </div>
    </form>
  );
}
