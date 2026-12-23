import type { SpaceDetailView } from '@aforo/contracts';
import { useEffect, useRef, useState } from 'react';
import { ARRANGEMENT_NAMES, describeArrangement, type FurnitureModel } from '../../lib/layout.js';
import { FloorPlan } from './FloorPlan.js';
import { RoomCanvas, supportsWebGL } from './RoomCanvas.js';

const STORAGE_KEY = 'aforo:vista-sala';
type View = '3d' | 'plan';

/** El almacenamiento puede estar bloqueado; la preferencia no es imprescindible. */
function readView(): View {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'plan' ? 'plan' : '3d';
  } catch {
    return '3d';
  }
}
function saveView(view: View) {
  try {
    localStorage.setItem(STORAGE_KEY, view);
  } catch {
    // Sin almacenamiento, la elección dura lo que dure la página.
  }
}

/** Sala en 3D o en plano. Ambas vistas salen de los mismos datos y dicen lo mismo. */
export function RoomViewer({ space }: { space: SpaceDetailView }) {
  const frame = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [view, setView] = useState<View>(readView);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [highlighted, setHighlighted] = useState<FurnitureModel | null>(null);

  // La escena pesa más que el resto de la página: se pide al acercarse a ella.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  const { layout } = space;
  const arrangement = layout.arrangements[index] ?? layout.arrangements[0];
  if (!arrangement) return null;
  const groups = describeArrangement(arrangement, space.equipment);
  const unavailable = failed || !supportsWebGL();
  const showScene = view === '3d' && near && !unavailable;
  const toggle = (model: FurnitureModel) => {
    setHighlighted((current) => (current === model ? null : model));
  };

  const plan = (
    <div className="size-full p-4 sm:p-8">
      <FloorPlan
        layout={layout}
        arrangement={arrangement}
        highlighted={highlighted}
        label={`Plano de ${space.name}, distribución ${ARRANGEMENT_NAMES[arrangement.key]}: ${groups
          .map(({ title }) => title)
          .join(', ')}`}
      />
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_19rem]">
      <div
        ref={frame}
        className={`relative aspect-[4/3] overflow-hidden rounded-2xl sm:aspect-[16/10] ${showScene ? 'ground' : 'bg-white'}`}
      >
        {showScene ? (
          <RoomCanvas
            fallback={plan}
            layout={layout}
            arrangement={arrangement}
            info={space}
            highlighted={highlighted}
            label={`Vista en 3D de ${space.name}. Las flechas giran la cámara; más y menos la acercan y la alejan.`}
            onSelect={toggle}
            onFail={() => {
              setFailed(true);
            }}
          />
        ) : (
          plan
        )}
      </div>

      <div className="grid content-start gap-6">
        <div role="group" aria-label="Vista" className="grid grid-cols-2 gap-2">
          {(['3d', 'plan'] as const).map((option) => (
            <button
              key={option}
              type="button"
              className="choice px-3"
              aria-pressed={(unavailable ? 'plan' : view) === option}
              disabled={option === '3d' && unavailable}
              onClick={() => {
                setView(option);
                saveView(option);
              }}
            >
              {option === '3d' ? 'Vista 3D' : 'Plano'}
            </button>
          ))}
        </div>
        {unavailable ? (
          <p role="status" className="text-soft">
            La vista 3D no está disponible en este navegador. El plano muestra lo mismo.
          </p>
        ) : null}

        {layout.arrangements.length > 1 ? (
          <fieldset>
            <legend className="mb-2 font-semibold">Distribución</legend>
            <div className="flex flex-wrap gap-2">
              {layout.arrangements.map(({ key }, option) => (
                <button
                  key={key}
                  type="button"
                  className="choice flex-1 px-4"
                  aria-pressed={option === index}
                  onClick={() => {
                    setIndex(option);
                    setHighlighted(null);
                  }}
                >
                  {ARRANGEMENT_NAMES[key]}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        <section aria-label="Qué hay en la sala">
          <h3 className="mb-2 font-semibold">Señala una pieza</h3>
          <ul className="grid gap-2">
            {groups.map(({ model, title, detail }) => (
              <li key={model}>
                <button
                  type="button"
                  aria-pressed={highlighted === model}
                  className="choice w-full px-4 py-2 text-left"
                  onClick={() => {
                    toggle(model);
                  }}
                >
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-base font-normal opacity-90">{detail}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
