import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { errorMessage, publicApi } from '@/services/api';
import { formatLongDate } from '@/domain/time';
import { ErrorNote, PublicShell } from '@/components/ui';

/**
 * Confirmación de asistencia desde el enlace del recordatorio.
 * Abrir el enlace solo MUESTRA el turno: confirmar exige un clic (evita que un antivirus o la vista previa del correo
 * confirmen por el paciente). La credencial es la del recordatorio; el enlace original de cancelación no sirve acá.
 */
export default function PatientConfirm() {
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const info = useQuery({ queryKey: ['confirm-info', token], queryFn: () => publicApi.confirmInfo(token), enabled: !!token, retry: 0 });
  const [done, setDone] = useState(false);
  const confirm = useMutation({ mutationFn: () => publicApi.confirm(token), onSuccess: () => setDone(true) });

  const a = info.data?.appointment;
  const confirmed = done || info.data?.alreadyConfirmed;
  return (
    <PublicShell>
      <h1 className="text-4xl">Confirmar asistencia</h1>
      <div className="mt-6 space-y-5">
        {(!token || info.data?.found === false) && <p>No encontramos un turno para este enlace. Si ya lo cancelaste o ya pasó, no hace falta hacer nada más.</p>}
        {info.isLoading && token && <div className="h-10 w-2/3 animate-pulse rounded bg-line" aria-busy="true" />}
        {info.isError && <ErrorNote>No pudimos consultar el turno. Probá de nuevo en unos minutos.</ErrorNote>}
        {a && (
          <>
            <div className="rounded-card border border-line bg-surface p-4">
              <p className="font-medium">{a.serviceName}</p>
              <p>{formatLongDate(a.date)}, {a.startTime} h</p>
              <p className="text-muted">{a.coverageName}</p>
            </div>
            {confirmed && <p role="status" className="rounded-card bg-sage-soft p-4 font-medium">Tu turno quedó confirmado. ¡Te esperamos!</p>}
            {!confirmed && info.data?.canConfirm && (
              <>
                {confirm.isError && <ErrorNote>{errorMessage(confirm.error)}</ErrorNote>}
                <button className="btn-primary" type="button" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                  {confirm.isPending ? 'Confirmando…' : 'Confirmo que voy a asistir'}
                </button>
              </>
            )}
            {!confirmed && !info.data?.canConfirm && <ErrorNote>Este turno ya no admite confirmación. Si tenés dudas, comunicate con el consultorio.</ErrorNote>}
            {info.data?.canCancel && !done && (
              <p className="text-muted">¿No podés asistir? <Link className="text-petrol underline" to={`/turno/cancelar?t=${encodeURIComponent(token)}`}>Cancelar este turno</Link></p>
            )}
          </>
        )}
      </div>
    </PublicShell>
  );
}
