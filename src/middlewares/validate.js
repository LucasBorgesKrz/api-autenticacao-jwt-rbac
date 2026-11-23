import { ValidationError } from '../errors/AppError.js';

/**
 * Valida req[source] com Zod. Se falhar, lança ValidationError (400) e a
 * requisição não chega ao serviço/banco. Se passar, req[source] recebe os
 * dados já limpos (trim, lowercase, campos desconhecidos removidos).
 *
 * @param {import('zod').ZodType} schema
 * @param {'body' | 'params'} source
 */
export const validate =
  (schema, source = 'body') =>
  (req, _res, next) => {
    const result = schema.safeParse(req[source]);

    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || source,
        message: issue.message,
      }));
      return next(new ValidationError(details));
    }

    req[source] = result.data;
    next();
  };
