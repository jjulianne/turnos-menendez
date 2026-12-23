import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, DoorOpen, ExternalLink, Home, ListChecks, LogOut, Settings, Users } from 'lucide-react';
import { ApiError, adminApi } from '@/services/api';
import { ActivityIndicator, ToastProvider } from './common';
import Dashboard from './Dashboard';
import Agenda from './Agenda';
import Patients from './Patients';
import Availability from './Availability';
import Catalog from './Catalog';
import SettingsPage from './SettingsPage';

const NAV = [
  { to: '/panel', end: true, label: 'Inicio', short: 'Inicio', icon: Home },
  { to: '/panel/agenda', label: 'Agenda', short: 'Agenda', icon: CalendarDays },
  { to: '/panel/pacientes', label: 'Pacientes', short: 'Pacientes', icon: Users },
  { to: '/panel/disponibilidad', label: 'Disponibilidad', short: 'Horarios', icon: Clock },
  { to: '/panel/prestaciones', label: 'Prestaciones', short: 'Servicios', icon: ListChecks },
  { to: '/panel/ajustes', label: 'Ajustes', short: 'Ajustes', icon: Settings },
];

export default function AdminShell() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const session = useQuery({ queryKey: ['admin-session'], queryFn: adminApi.session, retry: false, staleTime: 60_000 });
  const logout = useMutation({ mutationFn: adminApi.logout, onSettled: () => { qc.clear(); nav('/panel/ingresar', { replace: true }); } });

  if (session.isLoading) return <main className="p-8" aria-busy="true"><div className="h-8 w-48 animate-pulse rounded bg-line" /></main>;
  if (session.isError && !(session.error instanceof ApiError && session.error.status === 401)) {
    return <main className="mx-auto max-w-xl p-8"><h1 className="text-2xl">No pudimos conectar con el servidor</h1><p className="mt-2 text-muted">Revisá la conexión y recargá la página.</p></main>;
  }
  if (!session.data?.authenticated) return <Navigate to="/panel/ingresar" replace />;

  return (
    <ToastProvider>
      <ActivityIndicator />
      <div className="min-h-screen lg:flex">
        {/* Escritorio: barra lateral. */}
        <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-line lg:bg-surface">
          <Brand className="px-6 py-8" subtitle />
          <nav aria-label="Secciones" className="flex flex-1 flex-col gap-1 px-4">
            {NAV.map(({ to, end, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex min-h-[48px] items-center gap-3 rounded-xl px-4 font-semibold transition-colors ${isActive ? 'bg-petrol text-white shadow-paper' : 'text-ink hover:bg-petrol-soft'}`}>
                <Icon className="h-5 w-5" aria-hidden />{label}
              </NavLink>
            ))}
          </nav>
          <div className="space-y-1 border-t border-line p-4">
            <a href="/" target="_blank" rel="noreferrer" className="flex min-h-[44px] items-center gap-3 rounded-xl px-4 text-muted hover:bg-petrol-soft"><ExternalLink className="h-5 w-5" aria-hidden />Ver la web pública</a>
            <button type="button" className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-4 text-left text-muted hover:bg-petrol-soft" onClick={() => logout.mutate()}><LogOut className="h-5 w-5" aria-hidden />Salir</button>
          </div>
        </aside>

        {/* Celular: barra superior con la marca y barra de navegación abajo, al alcance del pulgar. */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur lg:hidden">
          <Brand />
          <button type="button" className="btn-quiet !min-h-[40px] !px-4" onClick={() => logout.mutate()}><LogOut className="mr-2 h-4 w-4" aria-hidden />Salir</button>
        </header>

        <main className="min-w-0 flex-1 px-4 pb-28 pt-6 sm:px-8 lg:px-10 lg:pb-12 lg:pt-10">
          <div className="mx-auto max-w-6xl">
            <Routes>
              <Route index element={<Dashboard />} />
              <Route path="agenda" element={<Agenda />} />
              <Route path="pacientes" element={<Patients />} />
              <Route path="disponibilidad" element={<Availability />} />
              <Route path="prestaciones" element={<Catalog />} />
              <Route path="ajustes" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/panel" replace />} />
            </Routes>
          </div>
        </main>

        <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          {NAV.map(({ to, end, short, icon: Icon }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex min-h-[62px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${isActive ? 'text-petrol-dark' : 'text-muted'}`}>
              {({ isActive }) => (<><span className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${isActive ? 'bg-petrol-soft' : ''}`}><Icon className="h-5 w-5" aria-hidden /></span>{short}</>)}
            </NavLink>
          ))}
        </nav>
      </div>
    </ToastProvider>
  );
}

function Brand({ className = '', subtitle }: { className?: string; subtitle?: boolean }) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-petrol text-white shadow-paper"><DoorOpen className="h-6 w-6" aria-hidden /></span>
      <div>
        <p className="font-display text-xl font-semibold leading-tight text-petrol">Turnos Menendez</p>
        {subtitle && <p className="text-sm text-muted">Panel de la licenciada</p>}
      </div>
    </div>
  );
}
