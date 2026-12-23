import { describe, expect, it } from 'vitest';
import { Pace } from './pace.js';

const steps = (pace: Pace, deltas: number[]) => deltas.map((delta) => pace.step(delta));

describe('ritmo de las animaciones', () => {
  it('con fluidez avanza lo que ha pasado', () => {
    expect(steps(new Pace(), [0.016, 0.017, 0.016])).toEqual([0.016, 0.017, 0.016]);
  });

  it('al arrancar no cuenta el tiempo que llevaba parada', () => {
    const pace = new Pace();
    expect(steps(pace, [40, 0.016])).toEqual([0.05, 0.016]);
    pace.rest();
    expect(pace.step(90)).toBe(0.05);
  });

  it('un tirón suelto no la hace saltar', () => {
    expect(steps(new Pace(), [0.016, 0.4, 0.016, 0.016])).toEqual([0.016, 0.05, 0.016, 0.016]);
    // Tampoco el de compilar los materiales, que llega justo tras el primer fotograma.
    expect(steps(new Pace(), [40, 0.4, 0.016])).toEqual([0.05, 0.05, 0.016]);
  });

  it('si todos los fotogramas son lentos, no va a cámara lenta', () => {
    expect(steps(new Pace(), [40, 1, 1.1, 0.9])).toEqual([0.05, 0.05, 1, 0.9]);
  });
});
