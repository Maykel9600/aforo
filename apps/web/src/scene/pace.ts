/** Lo más que avanza de golpe una animación cuando aún no se sabe si el equipo es lento. */
const SMOOTH = 1 / 20;

/**
 * Segundos que avanza una animación en cada fotograma. Un tirón suelto no la hace saltar, pero si
 * todos los fotogramas tardan (sin tarjeta gráfica, por ejemplo) avanza lo que de verdad ha pasado:
 * a cámara lenta tendría la página ocupada mucho más tiempo.
 */
export class Pace {
  /** Lo que tardó el fotograma anterior; `null` si estaba parada. */
  private last: number | null = null;

  step(delta: number): number {
    const step = Math.min(delta, Math.max(SMOOTH, this.last ?? 0));
    // El primer intervalo incluye el tiempo parada: no dice nada del equipo.
    this.last = this.last === null ? 0 : delta;
    return step;
  }

  rest(): void {
    this.last = null;
  }
}
