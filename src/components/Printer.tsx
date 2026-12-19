import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, Clock3 } from 'lucide-react';
import { DUR, EASE, typeDuration, typeEase } from '@/lib/motion';

export interface ReceiptLine { id: string; label: string; value: string; /** Versión corta para el panel plegado del móvil. */ short?: string }
export interface ReceiptStatus { confirmed: boolean; text: string; /** true = vista previa, aún sin enviar */ preview?: boolean }

interface Props {
  title: string;
  professional: string;
  lines: ReceiptLine[];
  status?: ReceiptStatus;
  /** 'printing' mientras se completa; 'done' cuando el backend respondió y el comprobante sale. */
  stage: 'printing' | 'done';
  emitted?: string;
  /** Muestra solo las últimas líneas (móvil, panel plegado). */
  compact?: boolean;
}

/** Texto que se "tipea" carácter a carácter, como una impresora térmica. Se re-imprime si cambia el valor. */
function Typed({ text, className }: { text: string; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.span
      key={text} className={`block ${className ?? ''}`}
      initial={reduce ? false : { clipPath: 'inset(0 100% 0 0)' }} animate={{ clipPath: 'inset(0 0% 0 0)' }}
      transition={{ duration: typeDuration(text.length), ease: typeEase(text.length), delay: 0.1 }}
    >{text}</motion.span>
  );
}

/** Una línea: el papel "avanza" (altura) y luego se escribe el texto. */
function Row({ line, inline }: { line: ReceiptLine; inline?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <motion.li
      layout={false} initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0, transition: { duration: DUR.fast } }}
      transition={{ duration: DUR.base, ease: EASE }} className="overflow-hidden"
    >
      {inline ? (
        <div className="flex items-baseline gap-3 py-1">
          <span className="w-[5.6rem] shrink-0 text-[0.68rem] font-medium uppercase tracking-[0.12em] text-muted">{line.label}</span>
          <Typed text={line.short ?? line.value} className="min-w-0 truncate text-base font-medium text-ink" />
        </div>
      ) : (
        <div className="py-1.5">
          <span className="block text-[0.7rem] font-medium uppercase tracking-[0.14em] text-muted">{line.label}</span>
          <Typed text={line.value} className="text-[1.02rem] font-medium leading-snug text-ink" />
        </div>
      )}
    </motion.li>
  );
}

/** true mientras se imprime algo nuevo (dura lo que tarda en escribirse la última línea). */
export function usePrinting(signature: string, done: boolean): boolean {
  const [printing, setPrinting] = useState(true);
  const first = useRef(true);
  useEffect(() => {
    if (done) { setPrinting(false); return; }
    setPrinting(true);
    const t = window.setTimeout(() => setPrinting(false), first.current ? 1100 : 850);
    first.current = false;
    return () => window.clearTimeout(t);
  }, [signature, done]);
  return printing;
}

export default function Printer({ title, professional, lines, status, stage, emitted, compact }: Props) {
  const reduce = useReducedMotion();
  const done = stage === 'done';

  // La impresora vibra mientras se imprime algo nuevo.
  const signature = lines.map((l) => `${l.id}:${l.value}`).join('|') + (status?.text ?? '');
  const printing = usePrinting(signature, done);

  const shown = compact ? lines.slice(-3) : lines;
  const fallback = compact && lines.length === 0;
  const shake = printing && !reduce;

  return (
    <div aria-label="Vista previa de tu comprobante" role="group" className="mx-auto w-full max-w-[380px]">
      {/* Impresora */}
      <motion.div
        className={`relative z-10 rounded-[22px] bg-petrol-dark px-5 shadow-[0_14px_24px_-12px_rgba(18,63,69,.7)] ${compact ? 'pb-2.5 pt-2.5' : 'pb-4 pt-3.5'}`}
        animate={shake ? { x: [0, -1.2, 1.2, -0.8, 0.8, 0], y: [0, 0.8, 0, 0.8, 0, 0] } : { x: 0, y: 0 }}
        transition={shake ? { duration: 0.32, repeat: Infinity, ease: 'linear' } : { duration: 0.2 }}
      >
        <div className="flex items-center justify-between">
          <span className="font-display text-base font-semibold tracking-wide text-white/90">{title}</span>
          <span className="flex items-center gap-2 text-xs text-white/70">
            {done ? 'Listo' : printing ? 'Imprimiendo' : 'En espera'}
            <motion.span aria-hidden className="h-2.5 w-2.5 rounded-full" animate={{ backgroundColor: done ? '#9CC3A6' : printing ? '#F2E7C4' : '#5F8A94' }} transition={{ duration: 0.2 }} />
          </span>
        </div>
        <div className={`rounded-full bg-black/60 shadow-inner ${compact ? 'mt-2 h-2' : 'mt-3 h-3'}`} />
      </motion.div>

      {/* Papel */}
      <motion.div
        className={`print-reset relative z-0 mx-auto -mt-2 w-[88%] ${done ? "mb-8" : ""}`}
        animate={done && !reduce ? { y: 22, rotate: -0.8 } : { y: 0, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 110, damping: 16, delay: done ? 0.25 : 0 }}
        style={{ transformOrigin: 'top center' }}
      >
        <div className={`receipt-print bg-surface font-mono text-ink shadow-paper ${compact ? 'px-4 pb-2 pt-3' : 'px-5 pb-3 pt-5'}`}>
          {!compact && <><div className="text-center">
            <p className="text-base font-medium uppercase tracking-[0.18em]">{title}</p>
            <p className="mt-0.5 text-sm text-muted">{professional}</p>
            <p className="mt-2 text-xs font-medium uppercase tracking-[0.2em] text-muted">Comprobante de solicitud</p>
          </div>
          <div className="my-3 border-t-2 border-dashed border-line" aria-hidden /></>}
          {fallback && <p className="py-1 text-sm text-muted">Tu comprobante se va imprimiendo a medida que completás los pasos.</p>}
          <ul>
            <AnimatePresence initial={false}>{shown.map((l) => <Row key={l.id} line={l} inline={compact} />)}</AnimatePresence>
          </ul>
          <AnimatePresence>
            {status && !compact && (
              <motion.div
                key="status" initial={reduce ? false : { opacity: 0, scale: 1.25, rotate: -4 }} animate={{ opacity: 1, scale: 1, rotate: -1.5 }}
                transition={{ delay: 0.15, duration: DUR.base, ease: EASE }}
                className={`mt-3 rounded-md border-2 px-3 py-2 text-center ${status.confirmed ? 'border-petrol text-petrol-dark' : 'border-dashed border-muted text-ink'}`}
              >
                <span className="flex items-center justify-center gap-2 text-sm font-medium uppercase tracking-wider">
                  {status.confirmed ? <CheckCircle2 className="h-5 w-5" aria-hidden /> : <Clock3 className="h-5 w-5" aria-hidden />}
                  {status.preview ? 'Estado al enviar' : 'Estado'}
                </span>
                <span className="mt-1 block text-base font-medium leading-snug">{status.text}</span>
              </motion.div>
            )}
          </AnimatePresence>
          {emitted && done && <p className="mt-3 text-center text-xs text-muted">Emitido el {emitted}</p>}
        </div>
        <div className="paper-edge" aria-hidden />
      </motion.div>
    </div>
  );
}
