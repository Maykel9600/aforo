import { useId, type ComponentProps, type ReactNode } from 'react';
import { ApiError } from '../api/client.js';

interface FieldProps {
  label: string;
  hint?: string | undefined;
  /** Error del envío; se muestran los mensajes de este campo. */
  error?: Error | null;
  name: string;
}

function useField({ label, hint, error, name }: FieldProps) {
  const id = useId();
  const messages =
    error instanceof ApiError
      ? error.errors.filter(({ path }) => path === name).map(({ message }) => message)
      : [];
  const hintId = hint ? `${id}-ayuda` : null;
  const errorId = messages.length > 0 ? `${id}-error` : null;
  const described = [hintId, errorId].filter(Boolean).join(' ');
  return {
    control: {
      id,
      name,
      className: 'field',
      ...(described ? { 'aria-describedby': described } : {}),
      ...(errorId ? { 'aria-invalid': true } : {}),
    },
    wrap: (input: ReactNode) => (
      <div className="labelled">
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        {input}
        {hintId ? (
          <p id={hintId} className="text-base text-soft">
            {hint}
          </p>
        ) : null}
        {errorId ? (
          <p id={errorId} className="text-base font-medium text-clay">
            {messages.join('. ')}
          </p>
        ) : null}
      </div>
    ),
  };
}

export function TextField({
  label,
  hint,
  error,
  ...input
}: FieldProps & Omit<ComponentProps<'input'>, 'name'>) {
  const { control, wrap } = useField({ label, hint, error: error ?? null, name: input.name });
  return wrap(<input {...input} {...control} />);
}

export function TextArea({
  label,
  hint,
  error,
  ...input
}: FieldProps & Omit<ComponentProps<'textarea'>, 'name'>) {
  const { control, wrap } = useField({ label, hint, error: error ?? null, name: input.name });
  return wrap(<textarea {...input} {...control} />);
}

export function SelectField({
  label,
  hint,
  error,
  children,
  ...input
}: FieldProps & Omit<ComponentProps<'select'>, 'name'>) {
  const { control, wrap } = useField({ label, hint, error: error ?? null, name: input.name });
  return wrap(
    <select {...input} {...control}>
      {children}
    </select>,
  );
}

/** Texto de un campo de formulario; los archivos no se usan en ningún sitio. */
export function readText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}
