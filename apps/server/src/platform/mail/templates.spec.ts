import { describe, expect, it } from 'vitest';
import { renderMail } from './templates.js';

describe('renderMail', () => {
  it('escapa HTML nos dados do usuário', () => {
    const mail = renderMail({
      template: 'verify-email',
      data: { name: '<script>alert(1)</script>', link: 'https://exemplo.org/v#token=a"b' },
    });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).toContain('a&quot;b');
    expect(mail.text).toContain('https://exemplo.org/v#token=a"b');
  });
});
