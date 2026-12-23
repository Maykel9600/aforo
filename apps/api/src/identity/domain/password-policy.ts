export type PasswordProblem = 'contains_email' | 'too_repetitive';

/** La longitud ya la valida el contrato. Aquí, lo que la haría fácil de adivinar. */
export function findPasswordProblem(password: string, email: string): PasswordProblem | null {
  const lower = password.normalize('NFKC').toLowerCase();
  const localPart = email.toLowerCase().split('@', 1)[0] ?? '';
  if (localPart.length >= 4 && lower.includes(localPart)) return 'contains_email';
  if (new Set(lower).size < 6) return 'too_repetitive';
  return null;
}
