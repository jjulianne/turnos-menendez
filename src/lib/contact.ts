/** Enlaces de contacto: WhatsApp y "Cómo llegar" (Google Maps). Funciones puras, sin red. */

/**
 * Número listo para wa.me (formato internacional sin "+"), para celulares argentinos.
 * Acepta como los escribe la gente: "11 5555-1234", "011 15 5555-1234", "+54 9 11 5555 1234", "+54 11 5555 1234".
 * Devuelve null si no hay dígitos suficientes.
 */
export function whatsappNumber(raw: string): string | null {
  let d = (raw ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length < 8) return null;
  if (d.startsWith('54')) {
    d = d.slice(2);
    if (d.startsWith('9')) return `54${d}`;
    d = d.replace(/^0/, '');
  } else {
    d = d.replace(/^0/, '');
  }
  // Quita el "15" que se marca desde un celular local después del código de área (2 a 4 dígitos).
  if (d.length === 12) for (const a of [2, 3, 4]) if (d.slice(a, a + 2) === '15') { d = d.slice(0, a) + d.slice(a + 2); break; }
  if (d.length === 10) return `549${d}`;
  return `54${d}`; // formato inesperado: mejor intentar que ocultar el enlace
}

export function whatsappUrl(raw: string, text?: string): string | undefined {
  const n = whatsappNumber(raw);
  if (!n) return undefined;
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Google Maps con la ruta hasta la dirección, desde donde esté la persona ("Cómo llegar"). */
export function directionsUrl(address: string): string {
  const full = /argentina/i.test(address) ? address : `${address}, Buenos Aires, Argentina`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(full)}&travelmode=transit`;
}

/** Ficha del lugar en Google Maps (para ver el mapa sin iniciar una ruta). */
export function mapPlaceUrl(address: string): string {
  const full = /argentina/i.test(address) ? address : `${address}, Buenos Aires, Argentina`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(full)}`;
}
