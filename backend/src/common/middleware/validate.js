import { BadRequestError } from '../errors.js';

export function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(new BadRequestError('Validation failed', parsed.error.flatten()));
      return;
    }
    req.body = parsed.data;
    next();
  };
}

export function validateQuery(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      next(new BadRequestError('Invalid query parameters', parsed.error.flatten()));
      return;
    }
    req.validatedQuery = parsed.data;
    next();
  };
}

export function parsePositiveIntId(raw, fieldName = 'id') {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    throw new BadRequestError(`Invalid ${fieldName} parameter`);
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new BadRequestError(`Invalid ${fieldName} parameter`);
  }
  return num;
}
