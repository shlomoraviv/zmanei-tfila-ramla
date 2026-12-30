export class AppError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;

  constructor(status: number, message: string, code = 'error', fields?: Record<string, string>) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function badRequest(message: string, fields?: Record<string, string>): AppError {
  return new AppError(400, message, 'bad_request', fields);
}

export function unauthorized(message = 'נדרשת התחברות'): AppError {
  return new AppError(401, message, 'unauthorized');
}

export function forbidden(message = 'אין לך הרשאה לפעולה זו'): AppError {
  return new AppError(403, message, 'forbidden');
}

export function notFound(message = 'הפריט המבוקש לא נמצא'): AppError {
  return new AppError(404, message, 'not_found');
}

export function conflict(message: string): AppError {
  return new AppError(409, message, 'conflict');
}

export function tooMany(message: string): AppError {
  return new AppError(429, message, 'rate_limited');
}
