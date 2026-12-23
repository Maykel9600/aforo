import { createLazyRoute } from '@tanstack/react-router';
import { allPhotos } from '../../media/photos.js';
import { PageHead } from '../../ui/PageHead.js';
import { Photo } from '../../ui/Photo.js';

function CreditsPage() {
  return (
    <>
      <PageHead title="Créditos">
        <p className="mt-5 max-w-prose text-xl">
          Las fotos son de StockSnap, con licencia CC0. No obliga a citar a sus autores; lo hacemos
          porque el trabajo es suyo. Ilustran salas inventadas.
        </p>
      </PageHead>
      <div className="page py-12">
        <h2 className="title-2">Fotografías</h2>
        <ul className="mt-6 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {allPhotos.map((photo) => (
            <li key={photo.source}>
              <Photo
                photo={photo}
                sizes="(min-width: 1024px) 23vw, (min-width: 640px) 45vw, 92vw"
                className="aspect-[3/2] rounded-lg"
              />
              <p className="mt-2">
                {photo.author}{' '}
                <a href={photo.source} className="link" rel="noreferrer">
                  en StockSnap
                </a>
              </p>
            </li>
          ))}
        </ul>
        <h2 className="title-2 mt-16">Salas en 3D</h2>
        <p className="mt-4 max-w-prose">
          Los muebles, la madera y la planta son propios, modelados en Blender para este proyecto.
        </p>
        <p className="mt-10">Tipografía: Public Sans, con licencia SIL Open Font License 1.1.</p>
      </div>
    </>
  );
}

export const Route = createLazyRoute('/creditos')({ component: CreditsPage });
