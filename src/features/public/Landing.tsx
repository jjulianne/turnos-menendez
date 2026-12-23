import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion, type Variants } from 'framer-motion';
import { Mail, MapPin, Clock } from 'lucide-react';
import WhatsAppIcon from '@/components/WhatsAppIcon';
import { publicApi } from '@/services/api';
import { DUR, EASE } from '@/lib/motion';
import DoorScene from '@/components/DoorScene';
import { DirectionsLink } from '@/components/Directions';
import { whatsappUrl } from '@/lib/contact';

const STEPS = ['Elegís la cobertura, el día y el horario.', 'Dejás tu nombre y tu teléfono.', 'Recibís tu comprobante. La licenciada confirma el turno.'];

export default function Landing() {
  const { data, isLoading, isError } = useQuery({ queryKey: ['public-config'], queryFn: publicApi.getConfig });
  const nav = useNavigate();
  const reduce = useReducedMotion();
  const [door, setDoor] = useState<'closed' | 'ajar' | 'open'>('closed');
  const entered = useRef(false);

  const enter = () => {
    if (door === 'open') return;
    setDoor('open');
  };
  const go = () => { if (!entered.current) { entered.current = true; nav('/turno', { state: { fromDoor: true } }); } };
  // Red de seguridad: si la animación no llegara a completarse, igual se navega.
  useEffect(() => { if (door === 'open') { const t = window.setTimeout(go, 1600); return () => window.clearTimeout(t); } }, [door]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (reduce || typeof window === 'undefined' || !window.matchMedia('(hover: none)').matches) return;
    const t1 = window.setTimeout(() => setDoor((d) => (d === 'closed' ? 'ajar' : d)), 1500);
    const t2 = window.setTimeout(() => setDoor((d) => (d === 'ajar' ? 'closed' : d)), 2700);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [reduce]);

  if (isLoading) return <main className="mx-auto max-w-2xl px-6 py-24" aria-busy="true"><div className="h-12 w-2/3 animate-pulse rounded bg-line" /></main>;
  if (isError || !data) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-24">
        <h1 className="text-4xl">No pudimos cargar la información</h1>
        <p className="mt-4 text-xl text-muted">Revisá tu conexión y volvé a intentar en unos minutos.</p>
      </main>
    );
  }
  const { settings, coverages, services } = data;
  const bookable = services.length > 0 && coverages.length > 0;
  const wa = settings.contactPhone ? whatsappUrl(settings.contactPhone, 'Hola, quisiera consultar por un turno.') : undefined;
  const tel = settings.contactPhone ? `tel:${settings.contactPhone.replace(/[^+\d]/g, '')}` : undefined;

  const container: Variants = { hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : 0.09, delayChildren: 0.05 } } };
  const item: Variants = { hidden: { opacity: 0, y: reduce ? 0 : 18 }, show: { opacity: 1, y: 0, transition: { duration: DUR.slow, ease: EASE } } };
  const reveal = { initial: { opacity: 0, y: reduce ? 0 : 20 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-60px' }, transition: { duration: DUR.slow, ease: EASE } };

  return (
    <div>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <span className="whitespace-nowrap font-display text-base font-semibold text-petrol min-[420px]:text-lg sm:text-xl">Turnos Menendez</span>
        {settings.contactPhone && <a href={wa ?? tel} {...(wa ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap rounded-full border-2 border-line bg-surface px-3 text-[15px] font-semibold hover:bg-petrol-soft sm:px-5 sm:text-lg"><WhatsAppIcon className="h-5 w-5 text-[#1EA952] sm:h-6 sm:w-6" /><span className="sr-only">{wa ? 'Escribir por WhatsApp al ' : 'Llamar al '}</span>{settings.contactPhone}</a>}
      </header>

      <main id="contenido">
        {/* Celular: el nombre a la izquierda y la puerta (más chica, con su efecto) a la derecha; el botón, ancho completo debajo.
            Escritorio: texto a la izquierda y puerta grande a la derecha. */}
        <section className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_clamp(128px,38vw,230px)] items-center gap-x-4 gap-y-5 px-5 pb-12 pt-2 sm:grid-cols-[minmax(0,1fr)_clamp(230px,36vw,320px)] sm:gap-x-8 sm:px-6 lg:min-h-[calc(100vh-88px)] lg:grid-cols-[1.05fr_0.95fr] lg:gap-x-12 lg:gap-y-0 lg:pb-16 lg:pt-0">
          <motion.div variants={container} initial="hidden" animate="show" className="contents lg:block lg:col-start-1 lg:row-start-1">
            <motion.h1 variants={item} className="col-start-1 row-start-1 min-w-0 text-[clamp(1.5rem,8.4vw,2.9rem)] text-petrol-dark sm:text-[clamp(2.8rem,6vw,4rem)] lg:text-[clamp(2.8rem,7vw,5.2rem)]">{settings.professionalName}</motion.h1>
            <motion.p variants={item} className="col-span-2 max-w-lg text-xl leading-snug text-ink sm:text-2xl lg:mt-6">Pedí tu turno en pocos pasos, <strong className="font-semibold">sin crear una cuenta</strong> y con tu comprobante al terminar.</motion.p>
            <motion.div variants={item} className="col-span-2 lg:mt-9">
              {bookable ? (
                <button
                  type="button" onClick={enter} disabled={door === 'open'}
                  onMouseEnter={() => door === 'closed' && setDoor('ajar')} onMouseLeave={() => door === 'ajar' && setDoor('closed')}
                  onFocus={() => door === 'closed' && setDoor('ajar')} onBlur={() => door === 'ajar' && setDoor('closed')}
                  className="btn-primary min-h-[64px] w-full whitespace-nowrap px-6 text-xl sm:w-auto sm:px-10 sm:text-2xl lg:min-h-[68px]"
                >Solicitar un turno</button>
              ) : <p className="max-w-md rounded-card bg-sage-soft p-5 text-xl">La reserva online estará disponible muy pronto.</p>}
            </motion.div>
            <motion.div variants={item} className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-lg text-muted lg:mt-6">
              <span className="flex items-start gap-2"><MapPin className="mt-1 h-5 w-5 shrink-0" aria-hidden />{settings.address}</span>
              <DirectionsLink address={settings.address} className="inline-flex min-h-[44px] items-center font-semibold text-petrol underline underline-offset-4 hover:text-petrol-dark" />
            </motion.div>
          </motion.div>

          <motion.div className="col-start-2 row-start-1 lg:col-start-2 lg:row-start-1" initial={{ opacity: 0, y: reduce ? 0 : 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, duration: 0.9, ease: EASE }}>
            <DoorScene professionalName={settings.professionalName} state={bookable ? door : 'closed'} onEntered={go} onActivate={bookable ? enter : undefined} />
          </motion.div>
        </section>

        <div className="mx-auto max-w-6xl space-y-16 px-6 pb-24">
          <motion.section aria-labelledby="como" className="border-t border-line pt-12" {...reveal}>
            <h2 id="como" className="text-4xl">Cómo funciona</h2>
            <ol className="mt-8 grid gap-8 md:grid-cols-3">
              {STEPS.map((t, i) => (
                <li key={t} className="flex gap-4"><span className="font-display text-5xl leading-none text-sage" aria-hidden>{i + 1}</span><span className="pt-1 text-xl">{t}</span></li>
              ))}
            </ol>
          </motion.section>

          {services.length > 0 && (
            <motion.section aria-labelledby="servicios" className="border-t border-line pt-12" {...reveal}>
              <h2 id="servicios" className="text-4xl">Servicios</h2>
              <ul className="mt-8 grid gap-4 sm:grid-cols-2">
                {services.map((s) => (
                  <li key={s.serviceId} className="rounded-card bg-surface p-6 shadow-paper"><p className="font-display text-2xl font-semibold">{s.name}</p>{s.publicDescription && <p className="mt-2 text-lg text-muted">{s.publicDescription}</p>}</li>
                ))}
              </ul>
            </motion.section>
          )}

          {coverages.length > 0 && (
            <motion.section aria-labelledby="coberturas" className="border-t border-line pt-12" {...reveal}>
              <h2 id="coberturas" className="text-4xl">Coberturas</h2>
              <ul className="mt-8 flex flex-wrap gap-3">{coverages.map((c) => <li key={c.coverageId} className="rounded-full border-2 border-line bg-surface px-6 py-2 text-lg font-semibold">{c.name}</li>)}</ul>
            </motion.section>
          )}

          <motion.section aria-labelledby="donde" className="border-t border-line pt-12" {...reveal}>
            <h2 id="donde" className="text-4xl">Dónde encontrarnos</h2>
            <ul className="mt-8 space-y-5 text-xl">
              <Info icon={MapPin}><span className="block">{settings.address}</span><DirectionsLink address={settings.address} className="btn-primary mt-3" /></Info>
              {settings.logisticsNote && <Info icon={Clock}>{settings.logisticsNote}</Info>}
              {settings.contactPhone && <Info icon={WhatsAppIcon} whatsapp>
                <a className="font-semibold underline underline-offset-4" href={wa ?? tel} {...(wa ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{settings.contactPhone}</a>
                <span className="block text-base text-muted">{wa ? 'Tocá el número para escribir por WhatsApp. ' : ''}{tel && <>¿Preferís llamar? <a className="underline underline-offset-4" href={tel}>Llamar</a></>}</span>
              </Info>}
              {settings.contactEmail && <Info icon={Mail}><a className="break-all font-semibold underline underline-offset-4" href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a></Info>}
            </ul>
          </motion.section>
        </div>
      </main>
    </div>
  );
}

function Info({ icon: Icon, whatsapp, children }: { icon: React.ComponentType<{ className?: string }>; whatsapp?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-4">
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${whatsapp ? 'bg-[#E3F6EA] text-[#1EA952]' : 'bg-sage-soft text-sage-deep'}`}><Icon className="h-6 w-6" /></span>
      <span className="pt-2">{children}</span>
    </li>
  );
}
