import { useEffect, useMemo, useRef, useState } from 'react';
import { WhereCard } from '@/components/Directions';
import { whatsappUrl } from '@/lib/contact';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Copy, Printer as PrinterIcon } from 'lucide-react';
import { ApiError, errorMessage, publicApi } from '@/services/api';
import { addDaysISO, formatLongDate, formatShortDate, todayAR } from '@/domain/time';
import type { BookingResult, Coverage, PublicConfig, Service, Slot } from '@/domain/types';
import Calendar from '@/components/Calendar';
import Printer, { type ReceiptLine, type ReceiptStatus } from '@/components/Printer';
import { TicketDock, TicketSheet } from '@/components/TicketDock';
import { DUR, EASE, stepVariants } from '@/lib/motion';
import { formatDni, isValidDni } from '@/lib/dni';
import { ErrorNote, Field, PublicShell, inputCls } from '@/components/ui';

type StepId = 'service' | 'coverage' | 'slot' | 'data' | 'summary';
const LABEL: Record<StepId, string> = { service: 'Prestación', coverage: 'Cobertura', slot: 'Fecha y hora', data: 'Tus datos', summary: 'Resumen' };

interface Form { patientName: string; patientDni: string; phone: string; email: string; website: string }

export default function BookingFlow() {
  const cfg = useQuery({ queryKey: ['public-config'], queryFn: publicApi.getConfig });
  const fromDoor = Boolean((useLocation().state as { fromDoor?: boolean } | null)?.fromDoor);
  const [veil, setVeil] = useState(fromDoor);
  return (
    <PublicShell wide>
      {/* Continuidad con la puerta: la luz del interior se disipa y aparece el consultorio. */}
      {veil && <motion.div aria-hidden className="pointer-events-none fixed inset-0 z-50" style={{ background: 'radial-gradient(120% 90% at 50% 45%, #FFF8E2 0%, #F7EBCB 60%, #F0E2BC 100%)' }} initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.7, ease: EASE }} onAnimationComplete={() => setVeil(false)} />}
      <motion.div initial={{ opacity: 0, scale: 1.03 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, ease: EASE }}>
        {cfg.isLoading && <div className="h-10 w-2/3 animate-pulse rounded bg-line" aria-busy="true" />}
        {cfg.isError && <ErrorNote>No pudimos cargar la información. Revisá tu conexión y volvé a intentar.</ErrorNote>}
        {cfg.data && <Flow config={cfg.data} />}
      </motion.div>
    </PublicShell>
  );
}

const emittedNow = () => new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });

function Flow({ config }: { config: PublicConfig }) {
  const { settings, services, coverages } = config;
  const reduce = useReducedMotion();
  const steps = useMemo<StepId[]>(() => [...(services.length > 1 ? ['service' as const] : []), 'coverage', 'slot', 'data', 'summary'], [services.length]);
  const [idx, setIdx] = useState(0);
  const [dir, setDir] = useState(1);
  const [service, setService] = useState<Service | undefined>(services.length === 1 ? services[0] : undefined);
  const [coverage, setCoverage] = useState<Coverage>();
  const [slot, setSlot] = useState<Slot>();
  const [form, setForm] = useState<Form>({ patientName: '', patientDni: '', phone: '', email: '', website: '' });
  const [dataPrinted, setDataPrinted] = useState(false);
  const [result, setResult] = useState<BookingResult>();
  const [emitted, setEmitted] = useState('');
  const [expanded, setExpanded] = useState(false); // comprobante en móvil
  const idempotencyKey = useRef(crypto.randomUUID());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const step = steps[idx] as StepId;

  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, [idx, result]);

  const book = useMutation({
    mutationFn: () => publicApi.book({
      serviceId: service!.serviceId, coverageId: coverage!.coverageId, date: slot!.date, startTime: slot!.startTime,
      patientName: form.patientName, patientDni: form.patientDni, phone: form.phone, ...(form.email ? { email: form.email } : {}), website: form.website,
      idempotencyKey: idempotencyKey.current,
    }),
    onSuccess: (r) => { setEmitted(emittedNow()); setResult(r); setExpanded(false); window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); },
    onError: (e) => { if (e instanceof ApiError && e.code === 'slot_unavailable') { setSlot(undefined); go(steps.indexOf('slot')); } },
  });

  const go = (to: number) => { setDir(to > idx ? 1 : -1); setIdx(to); };

  // El comprobante se arma con los datos reales del formulario. El estado final viene SIEMPRE del backend.
  const lines = useMemo<ReceiptLine[]>(() => {
    const l: ReceiptLine[] = [];
    if (service) l.push({ id: 'svc', label: 'Prestación', value: service.name });
    if (coverage) l.push({ id: 'cov', label: 'Cobertura', value: coverage.name });
    if (slot) { l.push({ id: 'date', label: 'Fecha', value: formatLongDate(slot.date), short: formatShortDate(slot.date) }); l.push({ id: 'time', label: 'Horario', value: `${slot.startTime} h` }); }
    if (dataPrinted || result) {
      l.push({ id: 'name', label: 'Paciente', value: form.patientName.trim() });
      l.push({ id: 'dni', label: 'DNI', value: formatDni(form.patientDni) });
      l.push({ id: 'phone', label: 'Teléfono', value: form.phone.trim() });
      if (form.email.trim()) l.push({ id: 'mail', label: 'Correo', value: form.email.trim() });
    }
    if ((step === 'summary' && dataPrinted) || result) l.push({ id: 'addr', label: 'Lugar', value: settings.address });
    return l;
  }, [service, coverage, slot, dataPrinted, result, form.patientName, form.patientDni, form.phone, form.email, step, settings.address]);

  const status = useMemo<ReceiptStatus | undefined>(() => {
    if (result) {
      const ok = result.appointment.status === 'confirmed';
      return { confirmed: ok, text: ok ? 'TURNO CONFIRMADO' : 'SOLICITUD PENDIENTE: la licenciada debe confirmarla' };
    }
    if (step === 'summary' && dataPrinted) return { confirmed: settings.autoConfirm, preview: true, text: settings.autoConfirm ? 'Se confirma automáticamente' : 'Quedará pendiente hasta que la licenciada la confirme' };
    return undefined;
  }, [result, step, dataPrinted, settings.autoConfirm]);

  if (services.length === 0 || coverages.length === 0) {
    return <><h1 className="text-4xl">Solicitar turno</h1><p className="mt-3 text-xl text-muted">Por el momento no hay turnos online disponibles. Volvé a intentar más tarde.</p></>;
  }

  const next = () => go(Math.min(idx + 1, steps.length - 1));
  const back = () => go(Math.max(idx - 1, 0));
  const canContinue = (step === 'service' && !!service) || (step === 'coverage' && !!coverage) || (step === 'slot' && !!slot);

  const printerProps = { title: 'Turnos Menendez', professional: settings.professionalName, lines, status, stage: (result ? 'done' : 'printing') as 'done' | 'printing', emitted };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-16">
      {/* Sector izquierdo: formulario */}
      <div className={`min-w-0 lg:pt-4 ${result ? '' : 'pb-28 lg:pb-0'}`}>
        {result ? <><Done result={result} settings={settings} email={form.email.trim() || undefined} /><div className="mt-10 lg:hidden"><Printer {...printerProps} /></div></> : (
          <>
            <nav aria-label="Progreso" className="mb-8">
              <p className="text-xl font-semibold text-petrol">Paso {idx + 1} de {steps.length}<span className="font-normal text-muted"> · {LABEL[step]}</span></p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-line" role="presentation">
                <motion.div className="h-full rounded-full bg-petrol" initial={false} animate={{ width: `${((idx + 1) / steps.length) * 100}%` }} transition={{ duration: reduce ? 0 : 0.5, ease: EASE }} />
              </div>
            </nav>
            <AnimatePresence mode="wait" custom={dir} initial={false}>
              <motion.div key={step} custom={dir} variants={stepVariants(reduce)} initial="enter" animate="center" exit="exit">
                <h1 ref={headingRef} tabIndex={-1} className="text-4xl outline-none sm:text-5xl">{TITLE[step]}</h1>
                <div className="mt-7">
                  {step === 'service' && <Choice items={services.map((s) => ({ id: s.serviceId, title: s.name, text: s.publicDescription }))} value={service?.serviceId} onChange={(id) => setService(services.find((s) => s.serviceId === id))} legend="Prestación" />}
                  {step === 'coverage' && <Choice items={coverages.map((c) => ({ id: c.coverageId, title: c.name }))} value={coverage?.coverageId} onChange={(id) => setCoverage(coverages.find((c) => c.coverageId === id))} legend="Cobertura" />}
                  {step === 'slot' && service && <SlotPicker service={service} horizonDays={settings.horizonDays} openWeekdays={config.openWeekdays} value={slot} onChange={setSlot} notice={book.error instanceof ApiError && book.error.code === 'slot_unavailable' ? errorMessage(book.error) : undefined} />}
                  {step === 'data' && <DataForm form={form} setForm={(f) => { setForm(f); setDataPrinted(false); }} collectEmail={settings.collectEmail} onSubmit={() => { setDataPrinted(true); next(); }} onBack={back} />}
                  {step === 'summary' && service && coverage && slot && (
                    <div className="space-y-6">
                      <p className="text-xl">Mirá tu comprobante: si todo está bien, enviá la solicitud.</p>
                      <p className="rounded-card bg-sage-soft p-5 text-lg">{settings.autoConfirm ? 'Tu turno quedará confirmado al enviar.' : 'Es una solicitud: el turno queda pendiente hasta que la licenciada lo confirme. No es un turno confirmado todavía.'}</p>
                      {book.isError && !(book.error instanceof ApiError && book.error.code === 'slot_unavailable') && <ErrorNote>{errorMessage(book.error)}</ErrorNote>}
                      <div className="flex flex-wrap gap-3">
                        <button className="btn-quiet" type="button" onClick={back} disabled={book.isPending}>Volver</button>
                        <button className="btn-primary" type="button" onClick={() => book.mutate()} disabled={book.isPending}>{book.isPending ? 'Enviando…' : 'Enviar solicitud'}</button>
                      </div>
                    </div>
                  )}
                </div>
                {(step === 'service' || step === 'coverage' || step === 'slot') && (
                  <div className="mt-9 flex flex-wrap gap-3">
                    {idx > 0 && <button className="btn-quiet" type="button" onClick={back}>Volver</button>}
                    <button className="btn-primary disabled:opacity-50" type="button" disabled={!canContinue} onClick={next}>Continuar</button>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </>
        )}
      </div>

      {/* Sector derecho: impresora (escritorio) */}
      <aside className="hidden lg:block"><div className="sticky top-6 pt-4"><Printer {...printerProps} /></div></aside>

      {/* Móvil: franja baja con la impresora; el comprobante completo se abre a pedido */}
      {!result && <><TicketDock lines={lines} onOpen={() => setExpanded(true)} /><TicketSheet open={expanded} onClose={() => setExpanded(false)}><Printer {...printerProps} /></TicketSheet></>}
    </div>
  );
}

const TITLE: Record<StepId, string> = {
  service: '¿Qué estudio necesitás?', coverage: '¿Con qué cobertura te atendés?', slot: 'Elegí día y horario', data: '¿A nombre de quién?', summary: 'Revisá y confirmá tu solicitud',
};

function Choice({ items, value, onChange, legend }: { items: { id: string; title: string; text?: string }[]; value?: string; onChange: (id: string) => void; legend: string }) {
  return (
    <fieldset>
      <legend className="sr-only">{legend}</legend>
      <div className="grid gap-3">
        {items.map((it) => (
          <label key={it.id} className={`flex min-h-[72px] cursor-pointer items-center gap-4 rounded-card border-2 p-5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-petrol ${value === it.id ? 'border-petrol bg-petrol-soft' : 'border-line bg-surface hover:border-petrol/50'}`}>
            <input type="radio" name={legend} className="h-6 w-6 shrink-0 accent-[#1B5A62]" checked={value === it.id} onChange={() => onChange(it.id)} />
            <span><span className="block text-xl font-semibold">{it.title}</span>{it.text && <span className="block text-base text-muted">{it.text}</span>}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function SlotPicker({ service, horizonDays, openWeekdays, value, onChange, notice }: { service: Service; horizonDays: number; openWeekdays?: number[]; value?: Slot; onChange: (s?: Slot) => void; notice?: string }) {
  const today = todayAR();
  const last = addDaysISO(today, horizonDays);
  const [ty, tm] = today.split('-').map(Number) as [number, number];
  const [view, setView] = useState({ year: ty, month: tm });
  const [day, setDay] = useState<string | undefined>(value?.date);
  const monthStart = `${view.year}-${String(view.month).padStart(2, '0')}-01`;
  const monthEnd = addDaysISO(new Date(Date.UTC(view.year, view.month, 1)).toISOString().slice(0, 10), -1);
  const from = monthStart < today ? today : monthStart;
  const to = monthEnd > last ? last : monthEnd;
  const q = useQuery({
    queryKey: ['slots', service.serviceId, from, to], queryFn: () => publicApi.getSlots(service.serviceId, from, to), enabled: from <= to, staleTime: 15_000,
  });
  const slots = q.data ?? [];
  const available = useMemo(() => new Set(slots.map((s) => s.date)), [slots]);
  const times = slots.filter((s) => s.date === day);
  const [ly, lm] = last.split('-').map(Number) as [number, number];

  return (
    <div className="space-y-5">
      {notice && <ErrorNote>{notice}</ErrorNote>}
      <Calendar
        openWeekdays={openWeekdays} year={view.year} month={view.month} loading={q.isFetching} available={available} selected={day}
        onMonthChange={(year, month) => { setView({ year, month }); }}
        canPrev={view.year * 12 + view.month > ty * 12 + tm} canNext={view.year * 12 + view.month < ly * 12 + lm}
        onSelect={(d) => { setDay(d); onChange(undefined); }}
      />
      {q.isError && <ErrorNote>No pudimos cargar los horarios. Probá de nuevo.</ErrorNote>}
      {!q.isFetching && !q.isError && slots.length === 0 && <p className="text-muted">No hay turnos disponibles en este mes. Probá con el mes siguiente.</p>}
      {day && (
        <fieldset>
          <legend className="mb-3 text-xl font-semibold">Horarios para el {formatLongDate(day)}</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {times.map((s) => {
              const sel = value?.date === s.date && value.startTime === s.startTime;
              return (
                <button key={s.startTime} type="button" aria-pressed={sel} onClick={() => onChange(s)}
                  className={`btn border-2 text-xl ${sel ? 'border-petrol bg-petrol text-white' : 'border-line bg-surface hover:bg-petrol-soft'}`}>{s.startTime}</button>
              );
            })}
          </div>
        </fieldset>
      )}
    </div>
  );
}

function DataForm({ form, setForm, collectEmail, onSubmit, onBack }: { form: Form; setForm: (f: Form) => void; collectEmail: boolean; onSubmit: () => void; onBack: () => void }) {
  const [touched, setTouched] = useState(false);
  const errors = {
    patientName: form.patientName.trim().length < 3 ? 'Ingresá nombre y apellido.' : '',
    patientDni: !isValidDni(form.patientDni) ? 'Ingresá tu DNI: 7 u 8 números.' : '',
    phone: !/^[+0-9()\-\s]{6,30}$/.test(form.phone.trim()) || form.phone.replace(/\D/g, '').length < 6 ? 'Ingresá un teléfono válido, solo números.' : '',
    email: form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim()) ? 'El correo no parece válido.' : '',
  };
  const invalid = Object.values(errors).some(Boolean);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const err = (k: keyof typeof errors) => (touched ? errors[k] : '');
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); setTouched(true); if (!invalid) onSubmit(); }}>
      <Field label="Nombre y apellido" htmlFor="name" error={err('patientName')}>
        <input id="name" className={inputCls} autoComplete="name" value={form.patientName} onChange={set('patientName')} maxLength={100} aria-invalid={!!err('patientName')} aria-describedby={err('patientName') ? 'name-err' : undefined} />
      </Field>
      <Field label="DNI" htmlFor="dni" hint="La licenciada lo usa como referencia de tu edad. No lo compartimos." error={err('patientDni')}>
        <input id="dni" className={inputCls} inputMode="numeric" autoComplete="off" placeholder="Ej.: 30.111.222" value={form.patientDni} onChange={(e) => setForm({ ...form, patientDni: formatDni(e.target.value) })} maxLength={10} aria-invalid={!!err('patientDni')} aria-describedby={err('patientDni') ? 'dni-err' : 'dni-hint'} />
      </Field>
      <Field label="Teléfono" htmlFor="phone" hint="Lo usamos solo para confirmar tu turno." error={err('phone')}>
        <input id="phone" className={inputCls} type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} maxLength={30} aria-invalid={!!err('phone')} aria-describedby={err('phone') ? 'phone-err' : 'phone-hint'} />
      </Field>
      {collectEmail && (
        <Field label="Correo electrónico (opcional)" htmlFor="email" error={err('email')}>
          <input id="email" className={inputCls} type="email" autoComplete="email" value={form.email} onChange={set('email')} maxLength={120} aria-invalid={!!err('email')} aria-describedby={err('email') ? 'email-err' : 'email-hint'} />
          {!err('email') && <p id="email-hint" className="mt-2 text-base text-muted">Te enviamos ahí tu turno. Si no lo ves, revisá <strong>Spam</strong> o <strong>Correo no deseado</strong>.</p>}
        </Field>
      )}
      {/* Honeypot: invisible para personas y lectores de pantalla. */}
      <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', height: 0, overflow: 'hidden' }}>
        <label>No completar este campo<input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></label>
      </div>
      <p className="text-base text-muted">Solo pedimos los datos necesarios para el turno: no pedimos datos clínicos.</p>
      <div className="flex flex-wrap gap-3">
        <button className="btn-quiet" type="button" onClick={onBack}>Volver</button>
        <button className="btn-primary" type="submit">Continuar</button>
      </div>
    </form>
  );
}

function Done({ result, settings, email }: { result: BookingResult; settings: PublicConfig['settings']; email?: string }) {
  const a = result.appointment;
  const [copied, setCopied] = useState(false);
  const link = result.cancelToken ? `${window.location.origin}/turno/cancelar?t=${result.cancelToken}` : '';
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);
  const confirmed = a.status === 'confirmed';
  return (
    <motion.div className="space-y-6" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5, duration: DUR.slow, ease: EASE }}>
      <div>
        <p className={`inline-block rounded-full px-4 py-1 text-base font-semibold ${confirmed ? 'bg-petrol-soft text-petrol-dark' : 'bg-line/60 text-ink'}`}>{confirmed ? 'Turno confirmado' : 'Pendiente de confirmación'}</p>
        <h1 ref={headingRef} tabIndex={-1} className="mt-4 text-4xl outline-none sm:text-5xl">{confirmed ? '¡Tu turno está confirmado!' : 'Recibimos tu solicitud'}</h1>
        <p className="mt-3 text-2xl font-semibold">{formatLongDate(a.date)}, {a.startTime} h</p>
      </div>
      <p className="text-xl">{confirmed ? 'Te esperamos.' : settings.confirmationText || 'La licenciada la revisará y te confirmará el turno. Hasta entonces, el turno no está confirmado.'}</p>
      {settings.logisticsNote && <p className="rounded-card bg-sage-soft p-5 text-lg">{settings.logisticsNote}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn-primary" onClick={() => window.print()}><PrinterIcon className="mr-2 h-5 w-5" aria-hidden />Imprimir o guardar comprobante</button>
        <Link to="/" className="btn-quiet">Volver al inicio</Link>
      </div>
      <p className="text-base text-muted">Al imprimir, elegí «Guardar como PDF» si querés conservarlo en tu dispositivo.</p>
      {link && (
        <div className="rounded-card border-2 border-line bg-surface p-5">
          <p className="text-lg font-semibold">Si necesitás cancelar</p>
          <p className="mt-1 text-base text-muted">Guardá este enlace: es personal y no volveremos a mostrarlo. {settings.patientCancellationLimitHours > 0 && `Podés cancelar hasta ${settings.patientCancellationLimitHours} h antes.`}</p>
          <p className="mt-2 break-all rounded-lg bg-paper p-3 text-base">{link}</p>
          <button type="button" className="btn-quiet mt-3" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true))}><Copy className="mr-2 h-4 w-4" aria-hidden />{copied ? 'Copiado' : 'Copiar enlace'}</button>
        </div>
      )}
      {email && (
        <p className="rounded-card border-2 border-ochre-line bg-ochre-soft p-5 text-lg">
          Te enviamos un correo a <strong className="break-all">{email}</strong>. <strong>Revisá también Spam o Correo no deseado</strong>: si está ahí, marcalo como «No es spam» para recibir el recordatorio.
        </p>
      )}
      <WhereCard address={settings.address} />
      {result.replayed && <p className="text-base text-muted">Este turno ya estaba registrado; no se creó uno nuevo.</p>}
      {(settings.contactPhone || settings.contactEmail) && (
        <p className="text-muted">Contacto: {settings.contactPhone && (whatsappUrl(settings.contactPhone)
          ? <a className="font-semibold text-petrol underline underline-offset-4" href={whatsappUrl(settings.contactPhone)} target="_blank" rel="noopener noreferrer">{settings.contactPhone} (WhatsApp)</a>
          : settings.contactPhone)}{settings.contactPhone && settings.contactEmail ? ' · ' : ''}{settings.contactEmail}</p>
      )}
    </motion.div>
  );
}
