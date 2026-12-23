/** Fechas siempre en la zona de la sede, nunca en la del navegador. */

const LOCALE = 'es-ES';
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${timeZone}|${JSON.stringify(options)}`;
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat(LOCALE, { timeZone, ...options });
    formatters.set(key, found);
  }
  return found;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const formatTime = (instant: string, timeZone: string): string =>
  formatter(timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(instant),
  );

export const formatDay = (instant: string, timeZone: string): string =>
  capitalize(
    formatter(timeZone, { weekday: 'long', day: 'numeric', month: 'long' }).format(
      new Date(instant),
    ),
  );

export const formatShortDay = (instant: string, timeZone: string): string =>
  capitalize(
    formatter(timeZone, { weekday: 'short', day: 'numeric', month: 'short' }).format(
      new Date(instant),
    ),
  );

export const formatTimeRange = (startsAt: string, endsAt: string, timeZone: string): string =>
  `${formatTime(startsAt, timeZone)} a ${formatTime(endsAt, timeZone)}`;

export const formatRange = (startsAt: string, endsAt: string, timeZone: string): string =>
  `${formatDay(startsAt, timeZone)}, de ${formatTimeRange(startsAt, endsAt, timeZone)}`;

/** Fecha local `AAAA-MM-DD` de un instante. */
export function localDate(instant: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    formatter(timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );
  return `${parts['year'] ?? ''}-${parts['month'] ?? ''}-${parts['day'] ?? ''}`;
}

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Partes de una fecha local, para la tira de días. No depende de ninguna zona. */
export function describeDate(date: string): { weekday: string; day: string; month: string } {
  const value = new Date(`${date}T12:00:00Z`);
  return {
    weekday: formatter('UTC', { weekday: 'short' }).format(value),
    day: formatter('UTC', { day: 'numeric' }).format(value),
    month: formatter('UTC', { month: 'short' }).format(value),
  };
}

export const formatDate = (date: string): string => formatDay(`${date}T12:00:00Z`, 'UTC');

const wallClock = (instant: number, timeZone: string): number => {
  const parts = Object.fromEntries(
    formatter(timeZone, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(instant))
      .map(({ type, value }) => [type, Number(value)]),
  );
  return Date.UTC(
    parts['year'] ?? 0,
    (parts['month'] ?? 1) - 1,
    parts['day'],
    parts['hour'],
    parts['minute'],
  );
};

/**
 * Instante que corresponde a una hora de reloj en la sede. Devuelve `null` si esa hora no existe
 * (al adelantar el reloj); si se repite (al atrasarlo), elige la primera.
 */
export function toInstant(date: string, time: string, timeZone: string): string | null {
  // `Date.parse` acepta textos incompletos y los interpreta a su manera.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const wanted = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(wanted)) return null;
  // Las dos diferencias horarias posibles alrededor de ese momento.
  const candidates = [-24, 24]
    .map((hours) => wanted + hours * 3_600_000)
    .map((near) => wanted - (wallClock(near, timeZone) - near))
    .filter((instant) => wallClock(instant, timeZone) === wanted);
  return candidates.length > 0 ? new Date(Math.min(...candidates)).toISOString() : null;
}

/** ¿Marca ahora el reloj de esa zona una hora distinta a la de quien mira? */
export const differsFromViewer = (instant: string, timeZone: string): boolean =>
  wallClock(Date.parse(instant), timeZone) !==
  wallClock(Date.parse(instant), Intl.DateTimeFormat().resolvedOptions().timeZone);

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  const text = hours === 1 ? '1 hora' : `${hours} horas`;
  return rest === 0 ? text : `${hours} h ${rest} min`;
}
