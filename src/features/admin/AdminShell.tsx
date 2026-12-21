import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, ExternalLink, Home, ListChecks, LogOut, Settings } from 'lucide-react';
import { ApiError, adminApi } from '@/services/api';
import { ActivityIndicator, ToastProvider } from './common';
import Dashboard from './Dashboard';
import Agenda from './Agenda';
import Availability from './Availability';
import Catalog from './Catalog';
import SettingsPage from './SettingsPage';

const NAV = [
  { to: '/panel', end: true, label: 'Inicio', icon: Home },
  { to: '/panel/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/panel/disponibilidad', label: 'Disponibilidad', icon: Clock },
  { to: '/panel/prestaciones', label: 'Prestaciones', icon: ListChecks },
  { to: '/panel/ajustes', label: 'Ajustes', icon: Settings },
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
        <aside className="border-b border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-72 lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between gap-3 px-4 py-3 lg:block lg:px-6 lg:py-8">
            <div>
              <p className="font-display text-xl font-semibold text-petrol">Turnos Menéndez</p>
              <p className="hidden text-sm text-muted lg:block">Panel de la licenciada</p>
            </div>
            <button type="button" className="btn-quiet !min-h-[40px] !px-4 lg:hidden" onClick={() => logout.mutate()}><LogOut className="mr-2 h-4 w-4" aria-hidden />Salir</button>
          </div>
          <nav aria-label="Secciones" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:overflow-visible lg:px-4">
            {NAV.map(({ to, end, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex min-h-[48px] shrink-0 items-center gap-3 rounded-xl px-4 font-semibold transition-colors ${isActive ? 'bg-petrol text-white shadow-paper' : 'text-ink hover:bg-petrol-soft'}`}>
                <Icon className="h-5 w-5" aria-hidden />{label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden space-y-2 border-t border-line p-4 lg:block">
            <a href="/" target="_blank" rel="noreferrer" className="flex min-h-[44px] items-center gap-3 rounded-xl px-4 text-muted hover:bg-petrol-soft"><ExternalLink className="h-5 w-5" aria-hidden />Ver la web pública</a>
            <button type="button" className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-4 text-left text-muted hover:bg-petrol-soft" onClick={() => logout.mutate()}><LogOut className="h-5 w-5" aria-hidden />Salir</button>
          </div>
        </aside>
        <main className="min-w-0 flex-1 px-4 py-8 sm:px-10 lg:py-10">
          <div className="mx-auto max-w-5xl">
          <Routes>
            <Route index element={<Dashboard />} />
            <Route path="agenda" element={<Agenda />} />
            <Route path="disponibilidad" element={<Availability />} />
            <Route path="prestaciones" element={<Catalog />} />
            <Route path="ajustes" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/panel" replace />} />
          </Routes>
          </div>
        </main>
      </div>
    </ToastProvider>
  );
}
