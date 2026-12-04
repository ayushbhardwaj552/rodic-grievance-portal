import { AppError } from '../errors.js';
import { logger } from '../logger.js';

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        requestId: req.requestId
      }
    });
    return;
  }

  if (err && err.name === 'MulterError') {
    const messageByCode = {
      LIMIT_FILE_SIZE: 'Uploaded file exceeds maximum allowed size (10 MB)',
      LIMIT_FILE_COUNT: 'Too many files uploaded (maximum 5 files allowed)',
      LIMIT_UNEXPECTED_FILE: 'Unexpected file upload field'
    };
    res.status(400).json({
      error: {
        code: 'UPLOAD_ERROR',
        message: messageByCode[err.code] || err.message || 'File upload failed',
        requestId: req.requestId
      }
    });
    return;
  }

  logger.error('unhandled_error', {
    requestId: req.requestId,
    path: req.originalUrl,
    method: req.method,
    message: err instanceof Error ? err.message : String(err)
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      requestId: req.requestId
    }
  });
}
