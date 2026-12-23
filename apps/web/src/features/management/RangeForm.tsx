import { type VenueView } from '@aforo/contracts';
import { useState } from 'react';
import { ApiError } from '../../api/client.js';
import { localDate, toInstant } from '../../lib/time.js';
import { readText, TextField } from '../../ui/Field.js';
import { ErrorNotice, Notice } from '../../ui/Notice.js';

/** Día y horas de una sala, en la zona de la sede. */
export function RangeFields({ venue, error }: { venue: VenueView; error: Error | null }) {
  const [today] = useState(() => localDate(new Date(), venue.timezone));
  return (
    <>
      <TextField label="Día" name="date" type="date" min={today} required />
      <div className="grid grid-cols-2 gap-4">
        <TextField
          label="Empieza"
          name="startsAt"
          type="time"
          step={900}
          required
          error={error}
          hint={`Hora de ${venue.city}`}
        />
        <TextField label="Acaba" name="endsAt" type="time" step={900} required error={error} />
      </div>
    </>
  );
}

class MissingHour extends Error {
  override message = 'Esa hora no existe ese día porque cambia el reloj. Elige otra.';
}

export function readRange(data: FormData, venue: VenueView): { startsAt: string; endsAt: string } {
  const date = readText(data, 'date');
  const startsAt = toInstant(date, readText(data, 'startsAt'), venue.timezone);
  const endsAt = toInstant(date, readText(data, 'endsAt'), venue.timezone);
  if (!startsAt || !endsAt) throw new MissingHour();
  return { startsAt, endsAt };
}

export function FormError({ error }: { error: Error | null }) {
  if (!error) return null;
  if (error instanceof MissingHour) return <Notice tone="error" title={error.message} />;
  if (error instanceof ApiError && error.code === 'slot_taken') {
    return (
      <Notice tone="error" title="La sala ya está ocupada a esa hora">
        <p>Elige otra franja o cancela antes lo que la ocupa.</p>
      </Notice>
    );
  }
  return <ErrorNotice error={error} />;
}
