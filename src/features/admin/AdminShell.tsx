import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, Home, ListChecks, LogOut, Settings } from 'lucide-react';
import { ApiError, adminApi } from '@/services/api';
import { ToastProvider } from './common';
import Dashboard from './Dashboard';
import Agenda from './Agenda';
import Availability from './Availability';
import Catalog from './Catalog';
import SettingsPage from './SettingsPage';

const NAV = [
  { to: '/panel', end: true, label: 'Inicio', icon: Home },
  { to: '/panel/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/panel/disponibilidad', label: 'Disponibilidad', icon: Clock },
  { to: '/panel/prestaciones', label: 'Prestaciones y coberturas', icon: ListChecks },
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
      <div className="min-h-screen lg:flex">
        <aside className="border-b border-line bg-surface lg:min-h-screen lg:w-64 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between px-4 py-3 lg:block">
            <p className="font-display text-lg text-petrol">Panel · Turnos</p>
            <button type="button" className="btn-quiet !min-h-[40px] lg:mt-3 lg:w-full" onClick={() => logout.mutate()}><LogOut className="mr-2 h-4 w-4" aria-hidden />Salir</button>
          </div>
          <nav aria-label="Secciones" className="flex gap-1 overflow-x-auto px-2 pb-2 lg:flex-col lg:px-3">
            {NAV.map(({ to, end, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-3 ${isActive ? 'bg-petrol text-white' : 'hover:bg-petrol-soft'}`}>
                <Icon className="h-4 w-4" aria-hidden />{label}
              </NavLink>
            ))}
          </nav>
        </aside>
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-8">
          <Routes>
            <Route index element={<Dashboard />} />
            <Route path="agenda" element={<Agenda />} />
            <Route path="disponibilidad" element={<Availability />} />
            <Route path="prestaciones" element={<Catalog />} />
            <Route path="ajustes" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/panel" replace />} />
          </Routes>
        </main>
      </div>
    </ToastProvider>
  );
}
