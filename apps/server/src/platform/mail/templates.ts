/** Modelos de e-mail transacional (pt-BR). Texto simples + HTML mínimo com escape. */

export type MailTemplate =
  | { template: 'verify-email'; data: { name: string; link: string } }
  | { template: 'already-registered'; data: { name: string; loginLink: string; resetLink: string } }
  | { template: 'reset-password'; data: { name: string; link: string } }
  | { template: 'password-changed'; data: { name: string } }
  | { template: 'account-deleted'; data: { name: string } };

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

function build(subject: string, paragraphs: string[], action?: { label: string; url: string }) {
  const text = [...paragraphs, ...(action ? [`${action.label}: ${action.url}`] : [])].join('\n\n');
  const html = [
    '<div style="font-family:sans-serif;max-width:560px;margin:auto;line-height:1.5">',
    ...paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`),
    action
      ? `<p><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:10px 18px;background:#6d5efc;color:#fff;border-radius:6px;text-decoration:none">${escapeHtml(action.label)}</a></p>`
      : '',
    '<p style="color:#666;font-size:12px">Open Stream</p></div>',
  ].join('');
  return { subject, text, html };
}

export function renderMail(mail: MailTemplate): RenderedMail {
  switch (mail.template) {
    case 'verify-email':
      return build(
        'Confirme seu e-mail',
        [
          `Olá, ${mail.data.name}!`,
          'Confirme seu endereço de e-mail para ativar sua conta. O link vale por 24 horas.',
        ],
        { label: 'Confirmar e-mail', url: mail.data.link },
      );
    case 'already-registered':
      return build('Tentativa de cadastro com seu e-mail', [
        `Olá, ${mail.data.name}.`,
        'Alguém tentou criar uma conta com este e-mail, mas ele já está cadastrado. Se foi você, entre na sua conta:',
        mail.data.loginLink,
        `Esqueceu a senha? Redefina em: ${mail.data.resetLink}`,
        'Se não foi você, ignore esta mensagem.',
      ]);
    case 'reset-password':
      return build(
        'Redefinição de senha',
        [
          `Olá, ${mail.data.name}.`,
          'Recebemos um pedido para redefinir sua senha. O link vale por 1 hora. Se não foi você, ignore esta mensagem.',
        ],
        { label: 'Redefinir senha', url: mail.data.link },
      );
    case 'password-changed':
      return build('Sua senha foi alterada', [
        `Olá, ${mail.data.name}.`,
        'A senha da sua conta foi alterada e as outras sessões foram encerradas. Se não foi você, redefina a senha imediatamente.',
      ]);
    case 'account-deleted':
      return build('Sua conta foi excluída', [
        `Olá, ${mail.data.name}.`,
        'Sua conta e seus dados pessoais foram excluídos, conforme solicitado.',
      ]);
  }
}
