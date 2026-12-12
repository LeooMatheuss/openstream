import { describe, expect, it } from 'vitest';
import { passwordIssues } from './password-policy.js';

describe('passwordIssues', () => {
  it('aceita uma frase-senha longa', () => {
    expect(passwordIssues('cavalo bateria grampo', 'ana@exemplo.org')).toEqual([]);
  });

  it('rejeita senhas curtas, comuns e repetitivas', () => {
    expect(passwordIssues('curta')).toContain('A senha deve ter ao menos 10 caracteres.');
    expect(passwordIssues('Senha12345')).toContain('Esta senha é muito comum.');
    expect(passwordIssues('aaaaaaaaaaaa')).toContain(
      'A senha não pode repetir um único caractere.',
    );
  });

  it('rejeita senha que contém o e-mail', () => {
    expect(passwordIssues('mariana2024!!', 'mariana@exemplo.org')).toContain(
      'A senha não pode conter o seu e-mail.',
    );
  });

  it('conta caracteres Unicode, não bytes', () => {
    expect(passwordIssues('ç'.repeat(9) + 'x')).toEqual([]);
    expect(passwordIssues('🎬'.repeat(9))).toContain('A senha deve ter ao menos 10 caracteres.');
  });

  it('limita o tamanho máximo', () => {
    expect(passwordIssues('a1'.repeat(65))).toContain('A senha deve ter no máximo 128 caracteres.');
  });
});
