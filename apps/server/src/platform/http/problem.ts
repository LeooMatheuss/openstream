import { HttpException, HttpStatus } from '@nestjs/common';

export interface FieldError {
  field: string;
  messages: string[];
}

/**
 * Erro de aplicação com código estável (para clientes) e mensagem legível (pt-BR).
 * Serializado como application/problem+json (RFC 9457) pelo ProblemFilter.
 */
export class AppError extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: string,
    detail: string,
    readonly errors?: FieldError[],
  ) {
    super({ code, detail, errors }, status);
  }
}

export const Errors = {
  unauthorized: (detail = 'Autenticação necessária.') =>
    new AppError(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', detail),
  forbidden: (detail = 'Você não tem permissão para esta ação.') =>
    new AppError(HttpStatus.FORBIDDEN, 'FORBIDDEN', detail),
  notFound: (detail = 'Recurso não encontrado.') =>
    new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', detail),
  conflict: (code: string, detail: string) => new AppError(HttpStatus.CONFLICT, code, detail),
  badRequest: (code: string, detail: string, errors?: FieldError[]) =>
    new AppError(HttpStatus.BAD_REQUEST, code, detail, errors),
  tooManyRequests: (retryAfterSeconds: number) =>
    new AppError(
      HttpStatus.TOO_MANY_REQUESTS,
      'RATE_LIMITED',
      `Muitas tentativas. Tente novamente em ${retryAfterSeconds} segundos.`,
    ),
};
