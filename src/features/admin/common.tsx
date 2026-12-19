import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import type { AppointmentStatus } from '@/domain/types';
import { STATUS_LABEL } from '@/domain/status';

const STATUS_STYLE: Record<AppointmentStatus, string> = {
  pending: 'bg-amber-100 text-amber-900',
  confirmed: 'bg-petrol-soft text-petrol-dark',
  cancelled: 'bg-red-100 text-alert',
  completed: 'bg-sage-soft text-ink',
  no_show: 'bg-line text-ink',
};

export const StatusBadge = ({ status }: { status: AppointmentStatus }) => (
  <span className={`inline-block rounded-full px-2.5 py-0.5 text-sm font-medium ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>
);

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
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
        {toast && <p className={`pointer-events-auto rounded-lg px-4 py-3 text-white shadow-lg ${toast.kind === 'ok' ? 'bg-petrol-dark' : 'bg-alert'}`}>{toast.text}</p>}
      </div>
    </ToastCtx.Provider>
  );
}

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <section className={`rounded-card border border-line bg-surface p-4 sm:p-5 ${className}`}>{children}</section>
);

export const selectCls = 'min-h-[44px] rounded-lg border border-line bg-surface px-3 text-base';
