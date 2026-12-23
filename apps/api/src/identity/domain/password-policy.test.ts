import { expect, it } from 'vitest';
import { findPasswordProblem } from './password-policy.js';

it.each([
  ['lucia.ferrer-2027', 'contains_email'],
  ['LUCIA.FERRER-2027', 'contains_email'],
  ['aaaaaaaaaaaa', 'too_repetitive'],
  ['ababababababab', 'too_repetitive'],
  ['barco verde sobre lino', null],
])('%s → %s', (password, expected) => {
  expect(findPasswordProblem(password, 'lucia.ferrer@example.test')).toBe(expected);
});

it('no rechaza por un usuario de correo demasiado corto', () => {
  expect(findPasswordProblem('barco verde sobre lino', 'a@example.test')).toBeNull();
});
