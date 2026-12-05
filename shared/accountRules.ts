export const ACCOUNT_USERNAME_MAX_LENGTH = 24;
export const ACCOUNT_PASSWORD_MAX_LENGTH = 128;
const ACCOUNT_PASSWORD_MIN_LENGTH = 8;

export function normaliseAccountUsername(username: string) {
  return username.trim().toLowerCase();
}

export function isValidAccountUsername(username: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,23}$/u.test(username.trim());
}

export function isValidAccountPassword(password: string): boolean {
  return password.length >= ACCOUNT_PASSWORD_MIN_LENGTH
    && password.length <= ACCOUNT_PASSWORD_MAX_LENGTH
    && /\S/u.test(password);
}
