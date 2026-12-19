import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export function PublicShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:p-3">Ir al contenido</a>
      <header>
        <div className={`mx-auto flex items-center justify-between px-6 py-5 ${wide ? 'max-w-6xl' : 'max-w-2xl'}`}>
          <Link to="/" className="font-display text-xl font-semibold text-petrol">Turnos Menéndez</Link>
        </div>
      </header>
      <main id="contenido" className={`mx-auto px-6 pb-16 pt-2 sm:px-10 ${wide ? 'max-w-6xl' : 'max-w-2xl'}`}>{children}</main>
    </div>
  );
}

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-2 block text-lg font-semibold">{label}</label>
      {children}
      {hint && !error && <p id={`${htmlFor}-hint`} className="mt-2 text-base text-muted">{hint}</p>}
      {error && <p id={`${htmlFor}-err`} role="alert" className="mt-2 text-base font-medium text-alert">{error}</p>}
    </div>
  );
}

export const inputCls = 'min-h-[56px] w-full rounded-xl border-2 border-line bg-surface px-4 py-3 text-lg text-ink placeholder:text-muted/70 focus:border-petrol';

export function ErrorNote({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-xl border-2 border-alert/40 bg-alert/5 p-4 font-medium text-alert">{children}</p>;
}
