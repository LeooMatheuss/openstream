import { HttpStatus } from '@nestjs/common';
import type { Request } from 'express';
import { AppError, Errors } from './problem.js';

/**
 * Lê o corpo binário (application/octet-stream) de uma requisição, com limite de tamanho.
 * Usado só nas rotas de envio de arquivos, depois da autenticação e da checagem de permissão:
 * nenhum outro endpoint aceita corpos grandes.
 */
export async function readBinaryBody(req: Request, maxBytes: number): Promise<Buffer> {
  const type = req.get('content-type')?.split(';')[0]?.trim();
  if (type !== 'application/octet-stream') {
    throw Errors.badRequest(
      'INVALID_CONTENT_TYPE',
      'Envie o arquivo como application/octet-stream.',
    );
  }
  const tooLarge = () =>
    new AppError(
      HttpStatus.PAYLOAD_TOO_LARGE,
      'PAYLOAD_TOO_LARGE',
      `O envio deve ter no máximo ${Math.floor(maxBytes / 1024 / 1024)} MB.`,
    );
  const declared = Number(req.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) {
      req.destroy();
      throw tooLarge();
    }
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}
