import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi, errorMessage } from '@/services/api';
import { ErrorNote, Field, inputCls } from '@/components/ui';

export default function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const nav = useNavigate();
  const qc = useQueryClient();
  const login = useMutation({
    mutationFn: () => adminApi.login(email, password),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['admin-session'] }); nav('/panel', { replace: true }); },
  });
  return (
    <main className="mx-auto max-w-md px-5 py-16">
      <h1 className="text-3xl">Ingreso al panel</h1>
      <p className="mt-2 text-muted">Acceso exclusivo para la licenciada.</p>
      <form className="mt-8 space-y-5" onSubmit={(e) => { e.preventDefault(); login.mutate(); }}>
        <Field label="Correo" htmlFor="email"><input id="email" type="email" className={inputCls} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
        <Field label="Clave" htmlFor="password"><input id="password" type="password" className={inputCls} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
        {login.isError && <ErrorNote>{errorMessage(login.error, 'No pudimos iniciar sesión. Probá de nuevo.')}</ErrorNote>}
        <button className="btn-primary w-full" type="submit" disabled={login.isPending}>{login.isPending ? 'Ingresando…' : 'Ingresar'}</button>
      </form>
    </main>
  );
}
