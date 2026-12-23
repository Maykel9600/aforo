import type { SpaceView } from '@aforo/contracts';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { PeopleFit } from './PeopleFit.js';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, 'aria-label': label }: { children: ReactNode; 'aria-label'?: string }) => (
    <a href="/" aria-label={label}>
      {children}
    </a>
  ),
}));

const space = (slug: string, name: string, capacity: number) =>
  ({ id: slug, slug, name, capacity, size: { width: 6, depth: 5 } }) as SpaceView;

it('propone la sala más pequeña en la que caben', () => {
  render(
    <PeopleFit
      spaces={[
        space('rotativa', 'Auditorio Rotativa', 60),
        space('tipos', 'Sala Tipos', 8),
        space('urdimbre', 'Sala Urdimbre', 12),
        space('sin-imagen', 'Sala Nueva', 10),
      ]}
    />,
  );
  const people = screen.getByRole('slider', { name: 'Número de personas' });
  const best = () =>
    screen
      .getAllByRole('status')
      .map(({ textContent }) => textContent)
      .join(' ');
  expect(best()).toContain('Sala Tipos');
  fireEvent.change(people, { target: { value: '9' } });
  expect(best()).toContain('Sala Urdimbre');
  fireEvent.change(people, { target: { value: '60' } });
  expect(best()).toContain('Auditorio Rotativa');
});
