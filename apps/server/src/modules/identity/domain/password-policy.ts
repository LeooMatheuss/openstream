/**
 * Política de senha baseada no NIST SP 800-63B: comprimento mínimo, sem regras de composição
 * artificiais, rejeitando senhas óbvias ou derivadas do e-mail.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

const COMMON_PASSWORDS = new Set([
  '1234567890',
  '12345678910',
  '0123456789',
  'qwertyuiop',
  'password123',
  'senha12345',
  'senha123456',
  'iloveyou123',
  'abcdefghij',
  'abc1234567',
  'asdfghjkl1',
  'qwerty1234',
  'trustno1234',
  'passw0rd123',
  'openstream',
  'openstream1',
]);

export function passwordIssues(password: string, email?: string): string[] {
  const issues: string[] = [];
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) {
    issues.push(`A senha deve ter ao menos ${PASSWORD_MIN_LENGTH} caracteres.`);
  }
  if (length > PASSWORD_MAX_LENGTH) {
    issues.push(`A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`);
  }
  const normalized = password.toLowerCase();
  if (COMMON_PASSWORDS.has(normalized)) issues.push('Esta senha é muito comum.');
  if (/^(.)\1+$/.test(password)) issues.push('A senha não pode repetir um único caractere.');
  const localPart = email?.split('@')[0]?.toLowerCase();
  if (localPart && localPart.length >= 4 && normalized.includes(localPart)) {
    issues.push('A senha não pode conter o seu e-mail.');
  }
  return issues;
}
