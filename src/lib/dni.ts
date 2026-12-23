/** DNI argentino. Se escribe como la gente quiera («30.111.222», «30 111 222») y se guarda solo con dígitos. */

export const dniDigits = (raw: string): string => (raw ?? '').replace(/\D/g, '');

/** 7 u 8 cifras (mismas reglas que el servidor). */
export const isValidDni = (raw: string): boolean => /^\d{7,8}$/.test(dniDigits(raw));

/** «30111222» → «30.111.222». Sirve para mostrarlo y también mientras se escribe (agrupa de a tres desde la derecha). */
export const formatDni = (raw: string): string => dniDigits(raw).slice(0, 8).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
