import type { ReactNode } from 'react';
import { rendersOf } from '../../media/renders.js';
import { RoomRender } from '../../ui/RoomRender.js';

const room = rendersOf('linotipia')[0]?.render;

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="ground" data-page-ground="brick">
      <div className="page grid items-center gap-x-14 gap-y-10 pt-4 pb-16 lg:min-h-[42rem] lg:grid-cols-2">
        <div className="panel w-full max-w-lg rounded-2xl p-6 sm:p-10">
          <h1 className="title-2">{title}</h1>
          <div className="mt-7 grid gap-5">{children}</div>
        </div>
        {room ? (
          <RoomRender
            render={room}
            sizes="(min-width: 1024px) 42vw, 1px"
            className="settle hidden lg:block"
          />
        ) : null}
      </div>
    </div>
  );
}
