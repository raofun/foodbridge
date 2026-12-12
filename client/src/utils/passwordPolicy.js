// Password strength rules applied wherever a password is set (sign-up, reset, admin creation).
// Keep in sync with server/src/utils/passwordPolicy.js.
export const PASSWORD_MIN_LENGTH = 12;

export const PASSWORD_RULES = [
  { id: 'length', label: `At least ${PASSWORD_MIN_LENGTH} characters`, test: (pw) => pw.length >= PASSWORD_MIN_LENGTH },
  { id: 'upper', label: 'One uppercase letter', test: (pw) => /[A-Z]/.test(pw) },
  { id: 'lower', label: 'One lowercase letter', test: (pw) => /[a-z]/.test(pw) },
  { id: 'number', label: 'One number', test: (pw) => /[0-9]/.test(pw) },
  { id: 'special', label: 'One special character', test: (pw) => /[^A-Za-z0-9]/.test(pw) },
];

export const PASSWORD_POLICY_MESSAGE =
  `Password must be at least ${PASSWORD_MIN_LENGTH} characters and include an uppercase letter, a lowercase letter, a number, and a special character.`;

// Returns null when the password meets every rule, otherwise an error message.
export function validatePassword(password) {
  if (typeof password !== 'string') return PASSWORD_POLICY_MESSAGE;
  return PASSWORD_RULES.every((rule) => rule.test(password)) ? null : PASSWORD_POLICY_MESSAGE;
}
