/** Formatos de vídeo do Internet Archive, do preferido ao menos desejado. */
const PREFERENCE = [
  'h.264 HD',
  'h.264',
  'MPEG4',
  'Matroska',
  'QuickTime',
  'MPEG2',
  'Ogg Video',
  'Cinepack',
];

export interface ArchiveFile {
  name: string;
  format?: string;
  size?: string;
  source?: string;
}

/**
 * Escolhe o arquivo de vídeo de um item do acervo. Prefere derivados H.264 (decodificação rápida e
 * boa qualidade) e, entre arquivos do mesmo formato, o maior que caiba no limite.
 */
export function pickArchiveVideo(files: ArchiveFile[], maxBytes: number): ArchiveFile | null {
  for (const format of PREFERENCE) {
    const candidates = files
      .filter((f) => f.format === format && !f.name.includes('/') && Number(f.size) > 0)
      .filter((f) => Number(f.size) <= maxBytes)
      .sort((a, b) => Number(b.size) - Number(a.size));
    if (candidates[0]) return candidates[0];
  }
  return null;
}
