import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Clipe sintético gerado pelo FFmpeg no global-setup (barras de teste + tom de 440 Hz, 12 s). */
export const CLIP_PATH = join(tmpdir(), 'openstream-e2e-clipe.mp4');

/**
 * Clipe de 12 s com dois áudios (Fase 14): o primeiro sem idioma informado e o segundo em japonês,
 * com nome ("Original").
 */
export const DUAL_AUDIO_CLIP_PATH = join(tmpdir(), 'openstream-e2e-clipe-dois-audios.mp4');

/** Clipe sintético de 90 s (mesma receita), para parar a reprodução no meio. */
export const LONG_CLIP_PATH = join(tmpdir(), 'openstream-e2e-clipe-longo.mp4');
