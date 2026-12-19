import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronUp, Printer as PrinterIcon, X } from 'lucide-react';
import { DUR, EASE, typeDuration, typeEase } from '@/lib/motion';
import { usePrinting, type ReceiptLine } from './Printer';

interface DockProps { lines: ReceiptLine[]; onOpen: () => void }

/**
 * Versión móvil de la impresora: una franja baja pegada al borde inferior.
 * El papel asoma por la ranura con la última línea impresa; al tocarla se abre el comprobante completo.
 * Ocupa ~80 px en lugar de media pantalla.
 */
export function TicketDock({ lines, onOpen }: DockProps) {
  const reduce = useReducedMotion();
  const last = lines[lines.length - 1];
  const printing = usePrinting(lines.map((l) => `${l.id}:${l.value}`).join('|'), false);
  const shake = printing && !reduce;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 lg:hidden">
      <div className="pointer-events-auto mx-auto max-w-md px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button type="button" onClick={onOpen} aria-label={`Ver comprobante completo. ${lines.length} datos impresos.`} className="relative block w-full text-left">
          {/* Papel que asoma por la ranura */}
          <div className="relative mx-5 h-[42px] overflow-hidden">
            <AnimatePresence initial={false}>
              {last && (
                <motion.div
                  key={last.id} className="absolute inset-x-0 bottom-0 flex items-baseline gap-3 rounded-t-sm bg-surface px-3 pb-2 pt-1.5 font-mono shadow-paper"
                  initial={reduce ? false : { y: 44 }} animate={{ y: 0 }} exit={{ y: 44, transition: { duration: DUR.fast } }} transition={{ duration: DUR.base, ease: EASE }}
                >
                  <span className="w-[4.6rem] shrink-0 text-[0.65rem] font-medium uppercase tracking-[0.12em] text-muted">{last.label}</span>
                  <motion.span
                    key={last.value} className="min-w-0 truncate text-base font-medium text-ink"
                    initial={reduce ? false : { clipPath: 'inset(0 100% 0 0)' }} animate={{ clipPath: 'inset(0 0% 0 0)' }}
                    transition={{ duration: typeDuration(last.value.length), ease: typeEase(last.value.length), delay: 0.15 }}
                  >{last.short ?? last.value}</motion.span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          {/* Cuerpo de la impresora */}
          <motion.div
            className="relative z-10 -mt-1 flex min-h-[48px] items-center justify-between rounded-2xl bg-petrol-dark px-4 shadow-[0_10px_22px_-10px_rgba(18,63,69,.8)]"
            animate={shake ? { x: [0, -1, 1, -0.6, 0.6, 0] } : { x: 0 }} transition={shake ? { duration: 0.3, repeat: Infinity, ease: 'linear' } : { duration: 0.15 }}
          >
            <span className="absolute inset-x-4 top-0 h-[3px] -translate-y-px rounded-full bg-black/60" aria-hidden />
            <span className="flex items-center gap-2 text-base font-semibold text-white"><PrinterIcon className="h-5 w-5" aria-hidden />Tu comprobante</span>
            <span className="flex items-center gap-2 text-sm text-white/80">{lines.length} {lines.length === 1 ? 'dato' : 'datos'}<ChevronUp className="h-5 w-5" aria-hidden /></span>
          </motion.div>
        </button>
      </div>
    </div>
  );
}

/** Hoja inferior con el comprobante completo (móvil). */
export function TicketSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: DUR.fast }}>
          <div className="absolute inset-0 bg-ink/45" onClick={onClose} aria-hidden />
          <motion.div
            role="dialog" aria-modal="true" aria-label="Tu comprobante"
            className="absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-3xl bg-paper px-5 pb-8 pt-4 shadow-2xl"
            initial={{ y: reduce ? 0 : '100%' }} animate={{ y: 0 }} exit={{ y: reduce ? 0 : '100%' }} transition={{ duration: reduce ? 0 : 0.4, ease: EASE }}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="font-display text-2xl font-semibold">Tu comprobante</p>
              <button ref={closeRef} type="button" onClick={onClose} className="btn-quiet !min-h-[48px] !px-4"><X className="mr-1 h-5 w-5" aria-hidden />Cerrar</button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
