import type { VenueView } from '@aforo/contracts';
import { useNavigate } from '@tanstack/react-router';
import { localDate } from '../../lib/time.js';
import { readText } from '../../ui/Field.js';
import { useNow } from '../../ui/useNow.js';

/** Buscador de la portada: lleva a la lista ya filtrada. */
export function Finder({ venues }: { venues: VenueView[] | undefined }) {
  const navigate = useNavigate();
  const now = useNow(60_000);
  return (
    <form
      aria-label="Buscar sala"
      className="panel grid grid-cols-2 items-end gap-3 rounded-2xl p-4 sm:p-5 lg:grid-cols-[1fr_1fr_2fr_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const personas = Number(readText(data, 'personas'));
        void navigate({
          to: '/salas',
          search: {
            dia: readText(data, 'dia') || undefined,
            sede: readText(data, 'sede') || undefined,
            personas: personas >= 1 ? personas : undefined,
          },
        });
      }}
    >
      <label className="labelled font-semibold">
        Día
        <input
          type="date"
          name="dia"
          min={localDate(new Date(now), 'Europe/Madrid')}
          className="field font-normal"
        />
      </label>
      <label className="labelled font-semibold">
        Personas
        <input
          type="number"
          name="personas"
          inputMode="numeric"
          min={1}
          max={1000}
          defaultValue={6}
          className="field font-normal"
        />
      </label>
      <label className="labelled col-span-2 font-semibold lg:col-span-1">
        Dónde
        <select name="sede" className="field font-normal">
          <option value="">Todas las ciudades</option>
          {venues?.map(({ slug, name, city }) => (
            <option key={slug} value={slug}>
              {city}: {name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn btn-sun col-span-2 px-8 lg:col-span-1">
        Buscar sala
      </button>
    </form>
  );
}
