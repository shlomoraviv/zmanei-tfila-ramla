import sanitizeHtml from 'sanitize-html';
import { ANNOUNCEMENT_TYPE_ORDER, type ApprovalMode, type AnnouncementType, type Role } from '../shared/constants';
import type { AnnouncementRow, PublicationPolicy, PublicAnnouncement } from '../shared/types';

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\))$/;
const FONT_SIZE_RE = /^(\d{1,3}(px|pt|em|rem|%)|xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger)$/;
const ALIGN_RE = /^(right|left|center|justify)$/;
const FONT_WEIGHT_RE = /^(bold|normal|[1-9]00)$/;
const FONT_STYLE_RE = /^(italic|normal)$/;
const TEXT_DECORATION_RE = /^(underline|line-through|none)$/;

const ALLOWED_STYLE_PROPS: Record<string, RegExp[]> = {
  color: [COLOR_RE],
  'background-color': [COLOR_RE],
  'font-size': [FONT_SIZE_RE],
  'text-align': [ALIGN_RE],
  'font-weight': [FONT_WEIGHT_RE],
  'font-style': [FONT_STYLE_RE],
  'text-decoration': [TEXT_DECORATION_RE],
};

function sanitizeStyleString(style: string): string {
  const out: string[] = [];
  for (const part of style.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const value = part.slice(idx + 1).trim();
    const allowed = ALLOWED_STYLE_PROPS[prop];
    if (!allowed) continue;
    if (allowed.some((re) => re.test(value))) out.push(`${prop}:${value}`);
  }
  return out.join(';');
}

function styleAttrs(attribs: Record<string, string | undefined>): Record<string, string> {
  const style = attribs.style ? sanitizeStyleString(attribs.style) : '';
  return style ? { style } : {};
}

const FONT_SIZE_MAP: Record<string, string> = {
  '1': '11px',
  '2': '13px',
  '3': '16px',
  '4': '18px',
  '5': '22px',
  '6': '28px',
  '7': '36px',
};

export function sanitizeRichHtml(input: string): string {
  return sanitizeHtml(input, {
    allowedTags: [
      'h2',
      'h3',
      'h4',
      'p',
      'br',
      'strong',
      'em',
      'u',
      's',
      'blockquote',
      'ul',
      'ol',
      'li',
      'a',
      'img',
      'hr',
      'span',
      'div',
    ],
    allowedAttributes: {
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
      '*': ['style'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesAppliedToAttributes: ['href', 'src'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    transformTags: {
      b: 'strong',
      i: 'em',
      font: (_tagName, attribs) => {
        const size = FONT_SIZE_MAP[attribs.size ?? ''] ?? null;
        const color = attribs.color && COLOR_RE.test(attribs.color) ? attribs.color : null;
        const style = [size ? `font-size:${size}` : '', color ? `color:${color}` : ''].filter(Boolean).join(';');
        const out: Record<string, string> = {};
        if (style) out.style = style;
        return { tagName: 'span', attribs: out };
      },
      a: (_tagName, attribs) => {
        const attrs: Record<string, string> = { target: '_blank', rel: 'noopener noreferrer nofollow' };
        if (attribs.href) attrs.href = attribs.href;
        return { tagName: 'a', attribs: attrs };
      },
      span: (_tagName, attribs) => ({ tagName: 'span', attribs: styleAttrs(attribs) }),
      p: (_tagName, attribs) => ({ tagName: 'p', attribs: styleAttrs(attribs) }),
      div: (_tagName, attribs) => ({ tagName: 'div', attribs: styleAttrs(attribs) }),
      h2: (_tagName, attribs) => ({ tagName: 'h2', attribs: styleAttrs(attribs) }),
      h3: (_tagName, attribs) => ({ tagName: 'h3', attribs: styleAttrs(attribs) }),
      h4: (_tagName, attribs) => ({ tagName: 'h4', attribs: styleAttrs(attribs) }),
      li: (_tagName, attribs) => ({ tagName: 'li', attribs: styleAttrs(attribs) }),
      blockquote: (_tagName, attribs) => ({ tagName: 'blockquote', attribs: styleAttrs(attribs) }),
    },
    exclusiveFilter: (frame) => {
      if (frame.tag === 'img') {
        const src = frame.attribs.src ?? '';
        return !/^\/files\/[A-Za-z0-9][A-Za-z0-9/_.-]{2,180}$/.test(src);
      }
      return false;
    },
  });
}

export function stripHtml(html: string): string {
  const text = sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} });
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function makeExcerpt(html: string, maxLength = 170): string {
  const text = stripHtml(html);
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

export function hasMeaningfulContent(html: string): boolean {
  const cleaned = sanitizeRichHtml(html);
  return stripHtml(cleaned).length > 0 || /<img\b[^>]*src="\/files\//.test(cleaned);
}

export function effectiveAnnouncementStatus(row: Pick<AnnouncementRow, 'status' | 'publish_at' | 'expires_at'>, nowMs: number): 'pending' | 'scheduled' | 'published' | 'expired' | 'rejected' {
  if (row.status === 'pending') return 'pending';
  if (row.status === 'rejected') return 'rejected';
  const publishMs = Date.parse(row.publish_at);
  if (Number.isFinite(publishMs) && publishMs > nowMs) return 'scheduled';
  if (row.expires_at && Date.parse(row.expires_at) <= nowMs) return 'expired';
  return 'published';
}

export function policyRequiresApproval(policy: PublicationPolicy, role: Role, type: AnnouncementType): boolean {
  if (role === 'super_admin') return false;
  const mode: ApprovalMode = role === 'gabai_manager' ? policy.gabai_manager[type] : policy.gabai_regional[type];
  return mode === 'approval';
}

export function isAnnouncementType(value: unknown): value is AnnouncementType {
  return typeof value === 'string' && (ANNOUNCEMENT_TYPE_ORDER as string[]).includes(value);
}

export function mapPublicAnnouncement(row: AnnouncementRow): PublicAnnouncement {
  return {
    id: row.id,
    title: row.title,
    body_html: row.body_html,
    excerpt: row.excerpt,
    scope: row.scope,
    shul_id: row.shul_id,
    shul_name: row.shul_name ?? null,
    type: row.type,
    pinned: Boolean(row.pinned),
    publish_at: row.publish_at,
    expires_at: row.expires_at,
  };
}

interface PublicAnnouncementQuery {
  nowMs?: number;
  shulId?: string;
  limit?: number;
}

export async function getPublicAnnouncements(db: D1Database, opts: PublicAnnouncementQuery = {}): Promise<PublicAnnouncement[]> {
  const nowMs = opts.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
  let sql = `SELECT a.*, s.name AS shul_name FROM announcements a LEFT JOIN shuls s ON s.id = a.shul_id
    WHERE a.status = 'published' AND a.publish_at <= ? AND (a.expires_at IS NULL OR a.expires_at > ?)`;
  const binds: unknown[] = [nowIso, nowIso];
  if (opts.shulId) {
    sql += ` AND a.scope = 'shul' AND a.shul_id = ? AND s.active = 1`;
    binds.push(opts.shulId);
  } else {
    sql += ` AND (a.scope = 'city' OR s.active = 1)`;
  }
  sql += ` ORDER BY a.pinned DESC, a.publish_at DESC LIMIT ?`;
  binds.push(limit);
  const rows = await db.prepare(sql).bind(...binds).all<AnnouncementRow>();
  return (rows.results ?? []).map(mapPublicAnnouncement);
}
