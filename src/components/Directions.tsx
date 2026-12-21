import { MapPin, Navigation } from 'lucide-react';
import { directionsUrl } from '@/lib/contact';

/** Botón «Cómo llegar»: abre Google Maps (o la app de mapas del celular) con la ruta hasta el consultorio. */
export function DirectionsLink({ address, className = 'btn-quiet', label = 'Cómo llegar' }: { address: string; className?: string; label?: string }) {
  return (
    <a href={directionsUrl(address)} target="_blank" rel="noopener noreferrer" className={className}>
      <Navigation className="mr-2 h-5 w-5 shrink-0" aria-hidden />{label}<span className="sr-only"> (se abre en Google Maps, en una pestaña nueva)</span>
    </a>
  );
}

/** Dirección + indicaciones + botón para llegar. */
export function WhereCard({ address, note }: { address: string; note?: string }) {
  return (
    <div className="rounded-card border-2 border-line bg-surface p-5">
      <p className="flex items-start gap-2 text-lg font-semibold"><MapPin className="mt-1 h-5 w-5 shrink-0 text-sage-deep" aria-hidden />{address}</p>
      {note && <p className="mt-2 text-base text-muted">{note}</p>}
      <DirectionsLink address={address} className="btn-primary mt-4 w-full sm:w-auto" />
    </div>
  );
}
