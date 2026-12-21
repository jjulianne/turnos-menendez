import { describe, expect, it } from 'vitest';
import { directionsUrl, whatsappNumber, whatsappUrl } from '../src/lib/contact';

describe('whatsappNumber', () => {
  it.each([
    ['11 5555-1234', '5491155551234'],
    ['011 15 5555-1234', '5491155551234'],
    ['(011) 5555 1234', '5491155551234'],
    ['+54 9 11 5555 1234', '5491155551234'],
    ['+54 11 5555 1234', '5491155551234'],
    ['+5491155551234', '5491155551234'],
    ['0351 15 555 1234', '5493515551234'],
    ['00 54 9 11 5555 1234', '5491155551234'],
  ])('%s → %s', (raw, out) => expect(whatsappNumber(raw)).toBe(out));
  it('sin dígitos suficientes no hay enlace', () => {
    expect(whatsappNumber('')).toBeNull();
    expect(whatsappUrl('abc')).toBeUndefined();
  });
  it('arma la URL con texto opcional', () => {
    expect(whatsappUrl('11 5555-1234', 'Hola')).toBe('https://wa.me/5491155551234?text=Hola');
  });
});

describe('directionsUrl', () => {
  it('codifica la dirección y agrega ciudad y país si faltan', () => {
    const u = new URL(directionsUrl('Arenales 2901, CABA'));
    expect(u.host).toBe('www.google.com');
    expect(u.searchParams.get('destination')).toBe('Arenales 2901, CABA, Buenos Aires, Argentina');
  });
  it('no duplica el país', () => {
    expect(new URL(directionsUrl('Arenales 2901, Buenos Aires, Argentina')).searchParams.get('destination')).toBe('Arenales 2901, Buenos Aires, Argentina');
  });
});
