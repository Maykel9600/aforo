import type { SpaceLayout } from '@aforo/contracts';
import { Canvas, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useRef, useSyncExternalStore } from 'react';
import { NeutralToneMapping } from 'three';
import type { Arrangement, FurnitureModel } from '../lib/layout.js';
import { CameraRig, INITIAL_GOAL, moveGoal, type CameraGoal } from './CameraRig.js';
import { azimuthTowards, CENTRE } from './framing.js';
import { Chairs, Plant, select, Tables } from './Furniture.js';
import { SIDES, sideOf } from './geometry.js';
import { Ambience, Floor, KeyLight, SunBlocker, Wall } from './Room.js';
import { Screen, SlatPanel, Whiteboard, type RoomInfo } from './WallPieces.js';

interface Props {
  layout: SpaceLayout;
  arrangement: Arrangement;
  info: RoomInfo;
  highlighted: FurnitureModel | null;
  label: string;
  onSelect: (model: FurnitureModel) => void;
  onContextLost: () => void;
  /** En la portada: sin botones ni llegada de cámara; la sala sigue un poco al ratón. */
  staged?: boolean;
  /** La escena ya está dibujada y se puede quitar la imagen que la suplía. */
  onReady?: () => void;
}

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const useReducedMotion = () =>
  useSyncExternalStore(
    (notify) => {
      motionQuery.addEventListener('change', notify);
      return () => {
        motionQuery.removeEventListener('change', notify);
      };
    },
    () => motionQuery.matches,
  );

function ContextWatcher({ onContextLost }: { onContextLost: () => void }) {
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    // Al desmontar, la propia librería pierde el contexto a propósito: eso no es un fallo.
    canvas.addEventListener('webglcontextlost', onContextLost);
    return () => {
      canvas.removeEventListener('webglcontextlost', onContextLost);
    };
  }, [canvas, onContextLost]);
  return null;
}

/** Vive junto a los modelos: su efecto corre cuando todos han llegado. */
function ReadySignal({ onReady }: { onReady: () => void }) {
  const invalidate = useThree((state) => state.invalidate);
  const notify = useRef(onReady);
  useEffect(() => {
    invalidate();
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          notify.current();
        });
      });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [invalidate]);
  return null;
}

/** Lo que va en la pared, no en el suelo. */
const hangs = (model: FurnitureModel) => model === 'screen' || model === 'whiteboard';

function centreOf(
  { items }: Arrangement,
  model: FurnitureModel | null,
  layout: SpaceLayout,
): readonly [number, number, number] {
  const group = items.filter((item) => item.model === model);
  if (group.length === 0) return [0, layout.height * CENTRE, 0];
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return [
    mean(group.map(({ x }) => x)) - layout.width / 2,
    model && hangs(model) ? 1.4 : 0.6,
    mean(group.map(({ z }) => z)) - layout.depth / 2,
  ];
}

const KEYS: Record<string, Partial<CameraGoal>> = {
  ArrowLeft: { azimuth: -0.25 },
  ArrowRight: { azimuth: 0.25 },
  ArrowUp: { polar: -0.15 },
  ArrowDown: { polar: 0.15 },
  '+': { zoom: 0.85 },
  '-': { zoom: 1 / 0.85 },
};

export function RoomScene(props: Props) {
  const { layout, arrangement, info, highlighted, label, onSelect, onContextLost } = props;
  const { staged = false, onReady } = props;
  const reducedMotion = useReducedMotion();
  const goal = useRef<CameraGoal>({ ...INITIAL_GOAL });
  const redraw = useRef<(() => void) | null>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const radius = Math.hypot(layout.width, layout.depth, layout.height) / 2;

  const pieces = { highlighted, onSelect, reducedMotion };
  const daylight = info.equipment.some(({ code }) => code === 'daylight');

  const move = (change: Partial<CameraGoal>) => {
    moveGoal(goal.current, change);
    redraw.current?.();
  };

  useEffect(() => {
    if (!staged || reducedMotion) return;
    let offset = 0;
    const follow = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.buttons !== 0) return;
      const next = (0.5 - event.clientX / window.innerWidth) * 0.28;
      moveGoal(goal.current, { azimuth: next - offset });
      offset = next;
      redraw.current?.();
    };
    window.addEventListener('pointermove', follow, { passive: true });
    return () => {
      window.removeEventListener('pointermove', follow);
    };
  }, [staged, reducedMotion]);

  // Si lo señalado cuelga de una pared que ahora está oculta, la cámara se pone enfrente.
  useEffect(() => {
    const item = arrangement.items.find(({ model }) => model === highlighted);
    if (!item || !hangs(item.model)) return;
    goal.current.azimuth = azimuthTowards(sideOf(item.rotation), goal.current.azimuth);
    redraw.current?.();
  }, [arrangement, highlighted]);

  return (
    <div className={`relative size-full ${staged ? '' : 'appear'}`}>
      <div
        role="application"
        aria-label={label}
        tabIndex={0}
        // En pantallas táctiles, arrastrar en vertical sigue desplazando la página.
        className="size-full cursor-grab touch-pan-y -outline-offset-4 active:cursor-grabbing"
        onKeyDown={(event) => {
          const change = KEYS[event.key];
          if (!change) return;
          event.preventDefault();
          move(change);
        }}
        onPointerDown={(event) => {
          if (event.isPrimary) {
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
          }
        }}
        onPointerMove={(event) => {
          const last = drag.current;
          if (last?.id !== event.pointerId) return;
          if (event.buttons === 0) {
            drag.current = null;
            return;
          }
          move({
            azimuth: (last.x - event.clientX) * 0.008,
            polar: (last.y - event.clientY) * 0.006,
          });
          drag.current = { id: last.id, x: event.clientX, y: event.clientY };
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <Canvas
          frameloop="demand"
          dpr={[1, 1.75]}
          shadows="percentage"
          camera={{ fov: 30, near: 0.5, far: radius * 16 }}
          gl={{
            antialias: true,
            powerPreference: 'low-power',
            toneMapping: NeutralToneMapping,
            localClippingEnabled: true,
          }}
          onCreated={({ invalidate }) => {
            redraw.current = invalidate;
          }}
        >
          <ContextWatcher onContextLost={onContextLost} />
          <Ambience daylight={daylight} />
          <KeyLight layout={layout} daylight={daylight} />
          <CameraRig
            goal={goal}
            layout={layout}
            close={highlighted !== null}
            focus={centreOf(arrangement, highlighted, layout)}
            reducedMotion={reducedMotion}
            arrives={!staged}
          />
          <Suspense fallback={null}>
            {onReady ? <ReadySignal onReady={onReady} /> : null}
            <group position={[-layout.width / 2, 0, -layout.depth / 2]}>
              <Floor layout={layout} />
              {daylight ? <SunBlocker layout={layout} /> : null}
              {SIDES.map((side) => (
                <Wall
                  key={side}
                  side={side}
                  layout={layout}
                  daylight={daylight}
                  reducedMotion={reducedMotion}
                >
                  {arrangement.items
                    .filter((item) => hangs(item.model) && sideOf(item.rotation) === side)
                    .map((item) => {
                      const Piece = item.model === 'screen' ? Screen : Whiteboard;
                      return (
                        <group key={item.id}>
                          {item.model === 'screen' ? (
                            <SlatPanel item={item} layout={layout} />
                          ) : null}
                          <Piece
                            item={item}
                            layout={layout}
                            info={info}
                            highlighted={highlighted}
                            onClick={select(onSelect, item.model)}
                          />
                        </group>
                      );
                    })}
                </Wall>
              ))}
              <Chairs {...pieces} layout={layout} arrangement={arrangement} />
              <Tables {...pieces} arrangement={arrangement} />
              {arrangement.items
                .filter(({ model }) => model === 'plant')
                .map((item) => (
                  <Plant key={item.id} item={item} highlighted={highlighted} onSelect={onSelect} />
                ))}
            </group>
          </Suspense>
        </Canvas>
      </div>
      <div className={staged ? 'hidden' : 'absolute right-3 bottom-3 flex gap-2'}>
        <button
          type="button"
          className="btn btn-quiet btn-small min-w-11 px-0"
          aria-label="Alejar"
          onClick={() => {
            move({ zoom: 1 / 0.85 });
          }}
        >
          −
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-small min-w-11 px-0"
          aria-label="Acercar"
          onClick={() => {
            move({ zoom: 0.85 });
          }}
        >
          +
        </button>
      </div>
    </div>
  );
}
