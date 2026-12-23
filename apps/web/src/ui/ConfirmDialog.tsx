import { useId, useRef, type ReactNode } from 'react';

interface Props {
  /** Botón que abre la pregunta. */
  trigger: string;
  /** A qué se refiere, para quien no ve la fila en la que está el botón. */
  about: string;
  title: string;
  children: ReactNode;
  confirm: string;
  dismiss?: string;
  pending?: boolean;
  onConfirm: () => void;
}

/** Pregunta antes de algo que no se puede deshacer. `<dialog>` ya gestiona foco y tecla Escape. */
export function ConfirmDialog(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return (
    <>
      <button
        type="button"
        className="btn btn-quiet btn-small"
        aria-label={`${props.trigger}: ${props.about}`}
        disabled={props.pending}
        onClick={() => dialog.current?.showModal()}
      >
        {props.trigger}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="appear w-[min(30rem,calc(100vw-2rem))] rounded-xl bg-white p-6 text-ink backdrop:bg-ink/50"
      >
        <h2 id={titleId} className="title-3">
          {props.title}
        </h2>
        <div className="mt-2 text-soft">{props.children}</div>
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              dialog.current?.close();
              props.onConfirm();
            }}
          >
            {props.confirm}
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => dialog.current?.close()}>
            {props.dismiss ?? 'Volver'}
          </button>
        </div>
      </dialog>
    </>
  );
}
