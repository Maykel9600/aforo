import { expect, it } from 'vitest';
import { safeReturn } from './return.js';

it('vuelve a la ruta pedida, con su búsqueda', () => {
  expect(safeReturn('/salas/1?hora=10')).toBe('/salas/1?hora=10');
});

it.each([undefined, '', 'https://otro.sitio', '//otro.sitio', '/\\otro.sitio', 'javascript:x'])(
  'no sale de la aplicación con %s',
  (path) => {
    expect(safeReturn(path)).toBe('/reservas');
  },
);
