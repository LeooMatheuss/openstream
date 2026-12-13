import { describe, expect, it } from 'vitest';
import { assertPublicUrl, isPublicAddress, OutboundBlockedError } from './safe-fetch.js';

describe('isPublicAddress', () => {
  it('recusa redes internas, reservadas e mapeadas', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.5',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
  });
  it('aceita endereços públicos', () => {
    expect(isPublicAddress('8.8.8.8')).toBe(true);
    expect(isPublicAddress('2606:4700:4700::1111')).toBe(true);
  });
});

describe('assertPublicUrl', () => {
  it('recusa esquemas, credenciais, portas e IPs internos', async () => {
    for (const url of [
      'file:///etc/passwd',
      'ftp://exemplo.org/a',
      'https://user:pass@exemplo.org/',
      'https://8.8.8.8:8080/',
      'http://127.0.0.1/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://169.254.169.254/latest/meta-data',
    ]) {
      await expect(assertPublicUrl(url), url).rejects.toBeInstanceOf(OutboundBlockedError);
    }
  });
  it('aceita IP público na porta padrão e redes privadas quando permitido', async () => {
    await expect(assertPublicUrl('https://8.8.8.8/guia.xml')).resolves.toBeInstanceOf(URL);
    await expect(assertPublicUrl('http://127.0.0.1:8080/', true)).resolves.toBeInstanceOf(URL);
  });
});
