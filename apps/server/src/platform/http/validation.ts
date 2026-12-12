import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
import { AppError, type FieldError } from './problem.js';

function flatten(errors: ValidationError[], parent = ''): FieldError[] {
  return errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    const own = error.constraints ? [{ field, messages: Object.values(error.constraints) }] : [];
    return [...own, ...flatten(error.children ?? [], field)];
  });
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) =>
      new AppError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Os dados enviados são inválidos.',
        flatten(errors),
      ),
  });
}
