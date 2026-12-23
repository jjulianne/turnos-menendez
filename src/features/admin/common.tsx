import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';
import Spinner from '@/components/Spinner';
import type { AppointmentStatus } from '@/domain/types';
import { STATUS_LABEL } from '@/domain/status';

const STATUS_STYLE: Record<AppointmentStatus, string> = {
  pending: 'bg-ochre-soft text-ochre ring-1 ring-ochre-line',
  confirmed: 'bg-petrol-soft text-petrol-dark ring-1 ring-petrol/20',
  cancelled: 'bg-alert/10 text-alert ring-1 ring-alert/25',
  completed: 'bg-sage-soft text-sage-deep ring-1 ring-sage/40',
  no_show: 'bg-line/60 text-ink ring-1 ring-line',
};

export const StatusBadge = ({ status }: { status: AppointmentStatus }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>
);

/** Se enciende con un pequeño retraso (no parpadea en pedidos instantáneos) y queda visible un mínimo, para que se llegue a ver. */
function useHoldBusy(busy: boolean, delay = 150, minVisible = 700) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (busy && !shown) { const t = window.setTimeout(() => setShown(true), delay); return () => window.clearTimeout(t); }
    if (!busy && shown) { const t = window.setTimeout(() => setShown(false), minVisible); return () => window.clearTimeout(t); }
    return undefined;
  }, [busy, shown, delay, minVisible]);
  return shown;
}

/**
 * Indicador global del panel: barra animada arriba de todo y un cartel «Guardando… / Cargando…».
 * Se activa con cualquier guardado o consulta en curso, así ninguna pantalla se queda «muda» esperando.
 */
export function ActivityIndicator() {
  const saving = useIsMutating() > 0;
  const loading = useIsFetching({ predicate: (q) => q.queryKey[0] !== 'admin-session' }) > 0;
  const shown = useHoldBusy(saving || loading);
  const label = saving ? 'Guardando cambios…' : 'Cargando…';
  // Si guarda, el cartel se queda con «Guardando» hasta terminar aunque después refresque datos.
  return (
    <>
      <div aria-hidden className={`fixed inset-x-0 top-0 z-50 h-1.5 overflow-hidden bg-petrol-soft transition-opacity duration-200 ${shown ? 'opacity-100' : 'opacity-0'}`}>
        <div className="h-full w-2/5 animate-indeterminate rounded-full bg-petrol" />
      </div>
      <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 px-4 lg:bottom-5">
        {shown && (
          <p className="flex items-center gap-3 rounded-full bg-petrol-dark px-6 py-3 text-lg font-semibold text-white shadow-paper">
            <Spinner className="h-5 w-5" />{label}
          </p>
        )}
      </div>
    </>
  );
}

/** Avisos de resultado (éxito/error) visibles para lectores de pantalla. */
type Toast = { kind: 'ok' | 'error'; text: string };
const ToastCtx = createContext<(t: Toast) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const show = useCallback((t: Toast) => { setToast(t); window.setTimeout(() => setToast(null), 6000); }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 lg:bottom-4">
        {toast && <p className={`pointer-events-auto rounded-lg px-4 py-3 text-white shadow-lg ${toast.kind === 'ok' ? 'bg-petrol-dark' : 'bg-alert'}`}>{toast.text}</p>}
      </div>
    </ToastCtx.Provider>
  );
}

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <section className={`rounded-card border border-line/70 bg-surface p-4 shadow-paper sm:p-6 ${className}`}>{children}</section>
);

/** Encabezado de cada pantalla del panel: mismo tono editorial que la web pública. */
export const PageHeader = ({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) => (
  <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
    <div>
      <p className="text-sm font-semibold uppercase tracking-[0.16em] text-sage-deep">Panel</p>
      <h1 className="mt-1 text-4xl text-petrol-dark">{title}</h1>
      {hint && <p className="mt-1 text-muted">{hint}</p>}
    </div>
    {action}
  </header>
);

export const selectCls = 'min-h-[44px] rounded-lg border border-line bg-surface px-3 text-base';
