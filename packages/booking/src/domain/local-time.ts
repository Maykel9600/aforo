const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    formatters.set(timezone, formatter);
  }
  return formatter;
}

export interface LocalTime {
  /** AAAA-MM-DD */
  date: string;
  /** ISO: 1 = lunes, 7 = domingo. */
  weekday: number;
  /** Minutos que marca el reloj desde las 00:00. */
  minutes: number;
}

/** Fecha y hora que marca el reloj de una zona en un instante dado. */
export function toLocalTime(instant: Date, timezone: string): LocalTime {
  const parts = Object.fromEntries(
    formatterFor(timezone)
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );
  const { year = '', month = '', day = '', hour = '', minute = '' } = parts;
  const date = `${year}-${month}-${day}`;
  return {
    date,
    weekday: new Date(`${date}T00:00:00Z`).getUTCDay() || 7,
    minutes: Number(hour) * 60 + Number(minute),
  };
}
