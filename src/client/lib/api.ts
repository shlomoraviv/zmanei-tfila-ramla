import type { ApiError } from '../../shared/types';
import { RequestError } from './requestError';
import { isStaticSite, staticApi } from './staticBackend';

export { RequestError };

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  form?: FormData;
  signal?: AbortSignal;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  if (isStaticSite) return staticApi<T>(path, method, options.body);
  const headers: Record<string, string> = { accept: 'application/json' };
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new RequestError('לא ניתן להתחבר לשרת. יש לבדוק את החיבור לאינטרנט ולנסות שוב.', 0, 'network');
  }
  const contentType = res.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  let payload: unknown = null;
  if (isJson) {
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
  }
  if (!res.ok) {
    const errBody = (payload ?? {}) as Partial<ApiError>;
    throw new RequestError(errBody.error || 'אירעה שגיאה בביצוע הפעולה. נסו שוב.', res.status, errBody.code, errBody.fields);
  }
  return payload as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof RequestError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return 'אירעה שגיאה בלתי צפויה. נסו שוב.';
}

export function errorFields(err: unknown): Record<string, string> {
  return err instanceof RequestError && err.fields ? err.fields : {};
}

export function isForbidden(err: unknown): boolean {
  return err instanceof RequestError && (err.status === 403 || err.status === 401);
}
