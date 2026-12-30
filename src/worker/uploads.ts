import { MAX_IMAGE_BYTES } from '../shared/constants';
import { randomId } from './crypto';
import { AppError, badRequest } from './errors';

export interface ImageTypeInfo {
  mime: string;
  ext: string;
}

export function detectImageType(bytes: Uint8Array): ImageTypeInfo | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return { mime: 'image/gif', ext: 'gif' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

export async function handleImageUpload(request: Request, bucket: R2Bucket, prefix: 'media' | 'shuls'): Promise<{ key: string; url: string; mime: string; size: number }> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.includes('multipart/form-data')) throw badRequest('יש לשלוח קובץ תמונה בטופס multipart');
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest('לא ניתן לקרוא את הקובץ שנשלח');
  }
  const file = form.get('file');
  if (!(file instanceof File)) throw badRequest('לא נבחר קובץ תמונה');
  if (file.size <= 0) throw badRequest('הקובץ ריק');
  if (file.size > MAX_IMAGE_BYTES) throw new AppError(413, 'התמונה גדולה מדי. הגודל המרבי הוא 5MB.', 'file_too_large');
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const info = detectImageType(bytes);
  if (!info) throw badRequest('סוג הקובץ אינו נתמך. יש להעלות תמונת JPG, PNG, WebP או GIF בלבד.');
  const key = `${prefix}/${randomId()}.${info.ext}`;
  await bucket.put(key, buffer, {
    httpMetadata: { contentType: info.mime, cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { uploadedAt: new Date().toISOString(), originalType: file.type.slice(0, 80) },
  });
  return { key, url: `/files/${key}`, mime: info.mime, size: file.size };
}

const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9/_.-]{2,180}$/;

export async function serveImage(_request: Request, bucket: R2Bucket, rawKey: string): Promise<Response> {
  const key = decodeURIComponent(rawKey);
  if (!KEY_RE.test(key) || key.includes('..') || key.includes('//')) {
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  const obj = await bucket.get(key);
  if (!obj) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const body = (obj as R2ObjectBody).body;
  const headers = new Headers();
  const type = obj.httpMetadata?.contentType ?? 'application/octet-stream';
  const safeType = /^image\/(jpeg|png|webp|gif)$/.test(type) ? type : 'application/octet-stream';
  headers.set('content-type', safeType);
  headers.set('content-length', String(obj.size));
  headers.set('etag', obj.httpEtag);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('content-security-policy', "default-src 'none'; sandbox");
  headers.set('cross-origin-resource-policy', 'same-origin');
  return new Response(body, { status: 200, headers });
}
