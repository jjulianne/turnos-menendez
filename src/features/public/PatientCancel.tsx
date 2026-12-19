import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { errorMessage, publicApi } from '@/services/api';
import { formatLongDate } from '@/domain/time';
import { ErrorNote, PublicShell } from '@/components/ui';

export default function PatientCancel() {
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const info = useQuery({ queryKey: ['cancel-info', token], queryFn: () => publicApi.cancelInfo(token), enabled: !!token, retry: 0 });
  const [done, setDone] = useState(false);
  const cancel = useMutation({ mutationFn: () => publicApi.cancel(token), onSuccess: () => setDone(true) });

  const a = info.data?.appointment;
  return (
    <PublicShell>
      <h1 className="text-4xl">Cancelar turno</h1>
      <div className="mt-6 space-y-5">
        {(!token || info.data?.found === false) && <p>No encontramos un turno para este enlace. Si ya lo cancelaste, no hace falta hacer nada más.</p>}
        {info.isLoading && token && <div className="h-10 w-2/3 animate-pulse rounded bg-line" aria-busy="true" />}
        {info.isError && <ErrorNote>No pudimos consultar el turno. Probá de nuevo en unos minutos.</ErrorNote>}
        {done && <p role="status" className="rounded-card bg-sage-soft p-4 font-medium">Tu turno fue cancelado. El horario quedó libre para otra persona.</p>}
        {a && !done && (
          <>
            <div className="rounded-card border border-line bg-surface p-4">
              <p className="font-medium">{a.serviceName}</p>
              <p>{formatLongDate(a.date)}, {a.startTime} h</p>
              <p className="text-muted">{a.coverageName}</p>
            </div>
            {info.data?.canCancel ? (
              <>
                {cancel.isError && <ErrorNote>{errorMessage(cancel.error)}</ErrorNote>}
                <button className="btn bg-alert text-white hover:opacity-90" type="button" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
                  {cancel.isPending ? 'Cancelando…' : 'Cancelar este turno'}
                </button>
              </>
            ) : (
              <ErrorNote>{reasonText(info.data?.reason, info.data?.limitHours)}</ErrorNote>
            )}
          </>
        )}
      </div>
    </PublicShell>
  );
}

function reasonText(reason?: string, hours?: number): string {
  if (reason === 'too_late') return `Ya pasó el plazo para cancelar online (hasta ${hours ?? 0} h antes). Comunicate con el consultorio.`;
  if (reason === 'cancellation_disabled') return 'La cancelación online no está habilitada. Comunicate con el consultorio.';
  return 'Este turno ya no puede cancelarse (está cancelado o ya fue atendido).';
}
