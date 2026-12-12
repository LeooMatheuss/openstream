/** Legendas aceitas: WebVTT ou SubRip (.srt), convertidas para WebVTT. */
export const MAX_SUBTITLE_BYTES = 2 * 1024 * 1024;

export function toWebVtt(input: Buffer): string {
  let text = input.toString('utf8');
  if (text.includes('�')) {
    // Muitas legendas antigas estão em Latin-1.
    text = input.toString('latin1');
  }
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/^WEBVTT(\s|$)/.test(text)) return text.endsWith('\n') ? text : `${text}\n`;

  const cue = /^(\d{1,2}:\d{2}:\d{2}),(\d{3}) --> (\d{1,2}:\d{2}:\d{2}),(\d{3})(.*)$/;
  if (!text.split('\n').some((line) => cue.test(line.trim()))) {
    throw new Error('Formato de legenda não reconhecido (use WebVTT ou SRT).');
  }
  const body = text
    .split('\n')
    .map((line) => {
      const m = cue.exec(line.trim());
      return m ? `${m[1]}.${m[2]} --> ${m[3]}.${m[4]}` : line;
    })
    .join('\n')
    .trim();
  return `WEBVTT\n\n${body}\n`;
}
