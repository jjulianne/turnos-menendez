import type { Variants } from 'framer-motion';

/**
 * Sistema de movimiento único para toda la experiencia pública.
 * Un solo vocabulario: entradas suaves con desaceleración, salidas más rápidas que las entradas,
 * impresión con paso "mecánico" (escalonado). Nada se repite en bucle.
 */
export const EASE = [0.22, 1, 0.36, 1] as const;          // desaceleración suave (entradas)
export const EASE_INOUT = [0.65, 0, 0.35, 1] as const;     // movimientos de cámara/puerta
export const DUR = { fast: 0.18, base: 0.34, slow: 0.7 } as const;

/** Cambio de paso del formulario. `custom` = dirección (1 avanza, -1 vuelve). */
export const stepVariants = (reduce: boolean | null): Variants => ({
  enter: (dir: number) => ({ opacity: 0, x: reduce ? 0 : dir * 32 }),
  center: { opacity: 1, x: 0, transition: { duration: reduce ? 0 : DUR.base, ease: EASE } },
  exit: (dir: number) => ({ opacity: 0, x: reduce ? 0 : dir * -32, transition: { duration: reduce ? 0 : DUR.fast, ease: EASE } }),
});

/** Escritura tipo impresora térmica: avanza de a caracteres, no de forma continua. */
export const typeEase = (chars: number) => (t: number) => Math.min(1, Math.round(t * Math.max(chars, 1)) / Math.max(chars, 1));

/** Duración de escritura proporcional al largo (con tope para no hacer esperar). */
export const typeDuration = (chars: number) => Math.min(0.9, 0.12 + chars * 0.018);
