/** Solo rutas propias: `//otro.sitio` también empieza por barra. */
export const safeReturn = (path: string | undefined): string =>
  path !== undefined && /^\/(?![/\\])/.test(path) ? path : '/reservas';
