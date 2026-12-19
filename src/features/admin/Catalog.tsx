import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, errorMessage } from '@/services/api';
import type { Coverage, Service } from '@/domain/types';
import { Field, inputCls } from '@/components/ui';
import { Card, useToast } from './common';

export default function Catalog() {
  const q = useQuery({ queryKey: ['admin-catalog'], queryFn: adminApi.catalog });
  return (
    <div className="space-y-10">
      <h1 className="text-3xl">Prestaciones y coberturas</h1>
      {q.isLoading && <div aria-busy="true" className="h-10 animate-pulse rounded bg-line" />}
      {q.isError && <p role="alert" className="text-alert">No pudimos cargar los datos.</p>}
      {q.data && (
        <>
          <ServiceList items={q.data.services} />
          <CoverageList items={q.data.coverages} />
        </>
      )}
    </div>
  );
}

function useSaver<T>(fn: (x: Partial<T>) => Promise<unknown>) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin-catalog'] }); void qc.invalidateQueries({ queryKey: ['public-config'] }); toast({ kind: 'ok', text: 'Guardado. Ya se refleja en la web.' }); },
    onError: (e) => toast({ kind: 'error', text: errorMessage(e) }),
  });
}

function ServiceList({ items }: { items: Service[] }) {
  const save = useSaver<Service>(adminApi.saveService);
  return (
    <section aria-labelledby="h-svc">
      <h2 id="h-svc" className="mb-1 text-2xl">Prestaciones</h2>
      <p className="mb-4 text-muted">Si dejás la duración vacía se usa la duración general del turno (en Ajustes). Para sacar una prestación de la web, desactivala: los turnos ya tomados no se modifican.</p>
      <div className="space-y-3">
        {items.map((s) => <ServiceRow key={s.serviceId + s.name} s={s} onSave={(x) => save.mutate(x)} pending={save.isPending} />)}
        <ServiceRow s={{ serviceId: '', name: '', publicDescription: '', active: true, order: items.length + 1 }} isNew onSave={(x) => save.mutate(x)} pending={save.isPending} />
      </div>
    </section>
  );
}

function ServiceRow({ s, onSave, pending, isNew }: { s: Service; onSave: (s: Partial<Service>) => void; pending: boolean; isNew?: boolean }) {
  const [f, setF] = useState({ ...s, durationMinutes: s.durationMinutes ?? ('' as number | '') });
  const id = `s-${s.serviceId || 'new'}`;
  return (
    <Card>
      <form className="grid gap-3 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); onSave({ ...f, durationMinutes: f.durationMinutes === '' ? undefined : Number(f.durationMinutes) }); if (isNew) setF({ ...s, durationMinutes: '' }); }}>
        <div className="sm:col-span-3"><Field label={isNew ? 'Nueva prestación' : 'Nombre'} htmlFor={`${id}-n`}><input id={`${id}-n`} required minLength={2} maxLength={100} className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Duración (min)" htmlFor={`${id}-d`}><input id={`${id}-d`} type="number" min={10} max={480} className={inputCls} value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: e.target.value === '' ? '' : Number(e.target.value) })} /></Field></div>
        <div><Field label="Orden" htmlFor={`${id}-o`}><input id={`${id}-o`} type="number" min={1} className={inputCls} value={f.order} onChange={(e) => setF({ ...f, order: Number(e.target.value) })} /></Field></div>
        <div className="sm:col-span-6"><Field label="Descripción pública" htmlFor={`${id}-p`}><input id={`${id}-p`} maxLength={300} className={inputCls} value={f.publicDescription} onChange={(e) => setF({ ...f, publicDescription: e.target.value })} /></Field></div>
        <div className="flex flex-wrap items-center gap-4 sm:col-span-6">
          {!isNew && <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Visible en la web</label>}
          <button className="btn-primary" disabled={pending}>{isNew ? 'Agregar' : 'Guardar'}</button>
        </div>
      </form>
    </Card>
  );
}

function CoverageList({ items }: { items: Coverage[] }) {
  const save = useSaver<Coverage>(adminApi.saveCoverage);
  return (
    <section aria-labelledby="h-cov">
      <h2 id="h-cov" className="mb-1 text-2xl">Coberturas</h2>
      <p className="mb-4 text-muted">Las coberturas desactivadas dejan de ofrecerse en la web; los turnos existentes conservan el nombre con el que se reservaron.</p>
      <div className="space-y-3">
        {items.map((c) => <CoverageRow key={c.coverageId + c.name} c={c} onSave={(x) => save.mutate(x)} pending={save.isPending} />)}
        <CoverageRow c={{ coverageId: '', name: '', active: true, order: items.length + 1 }} isNew onSave={(x) => save.mutate(x)} pending={save.isPending} />
      </div>
    </section>
  );
}

function CoverageRow({ c, onSave, pending, isNew }: { c: Coverage; onSave: (c: Partial<Coverage>) => void; pending: boolean; isNew?: boolean }) {
  const [f, setF] = useState(c);
  const id = `c-${c.coverageId || 'new'}`;
  return (
    <Card>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); onSave(f); if (isNew) setF(c); }}>
        <div className="min-w-[220px] flex-1"><Field label={isNew ? 'Nueva cobertura' : 'Nombre'} htmlFor={`${id}-n`}><input id={`${id}-n`} required minLength={2} maxLength={100} className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
        <div className="w-24"><Field label="Orden" htmlFor={`${id}-o`}><input id={`${id}-o`} type="number" min={1} className={inputCls} value={f.order} onChange={(e) => setF({ ...f, order: Number(e.target.value) })} /></Field></div>
        {!isNew && <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Visible en la web</label>}
        <button className="btn-primary" disabled={pending}>{isNew ? 'Agregar' : 'Guardar'}</button>
      </form>
    </Card>
  );
}
