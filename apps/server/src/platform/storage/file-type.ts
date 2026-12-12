/** Tipos de documento aceitos, reconhecidos pelo conteúdo (assinatura), nunca pelo nome ou cabeçalho. */
export type DocumentType = { contentType: string; extension: string };

const SIGNATURES: { bytes: number[]; offset?: number; type: DocumentType }[] = [
  {
    bytes: [0x25, 0x50, 0x44, 0x46, 0x2d],
    type: { contentType: 'application/pdf', extension: 'pdf' },
  },
  {
    bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    type: { contentType: 'image/png', extension: 'png' },
  },
  { bytes: [0xff, 0xd8, 0xff], type: { contentType: 'image/jpeg', extension: 'jpg' } },
];

export function detectDocumentType(data: Buffer): DocumentType | null {
  for (const { bytes, offset = 0, type } of SIGNATURES) {
    if (data.length >= offset + bytes.length && bytes.every((b, i) => data[offset + i] === b)) {
      return type;
    }
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    data.length >= 12 &&
    data.toString('latin1', 0, 4) === 'RIFF' &&
    data.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return { contentType: 'image/webp', extension: 'webp' };
  }
  return null;
}

/** Nome de arquivo seguro para exibir e para o cabeçalho Content-Disposition. */
export function safeFileName(name: string, fallback = 'arquivo'): string {
  const cleaned = name
    .normalize('NFC')
    .split('')
    .filter((c) => c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) !== 0x7f && !'\\/"'.includes(c))
    .join('')
    .trim()
    .slice(0, 255);
  return cleaned || fallback;
}
