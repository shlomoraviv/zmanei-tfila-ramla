import { CalendarDays, Landmark, Megaphone, Pin, Users } from 'lucide-react';
import type { PublicAnnouncement } from '../../shared/types';
import { ANNOUNCEMENT_TYPE_META, cx, formatDateTime, formatDateOnly } from '../lib/format';
import { Badge, Modal } from './ui';

export function AnnouncementTypeBadge({ type }: { type: PublicAnnouncement['type'] }) {
  const meta = ANNOUNCEMENT_TYPE_META[type];
  return <span className={cx('type-chip', `type-${meta.tone}`)}>{meta.label}</span>;
}

export function AnnouncementCard({
  announcement,
  onOpen,
  compact,
}: {
  announcement: PublicAnnouncement;
  onOpen: (a: PublicAnnouncement) => void;
  compact?: boolean;
}) {
  const meta = ANNOUNCEMENT_TYPE_META[announcement.type];
  return (
    <button
      type="button"
      className={cx('announce-card', `announce-${meta.tone}`, announcement.pinned && 'is-pinned', compact && 'is-compact')}
      onClick={() => onOpen(announcement)}
    >
      <span className="announce-card-bar" aria-hidden="true" />
      <span className="announce-card-body">
        <span className="announce-card-top">
          <AnnouncementTypeBadge type={announcement.type} />
          {announcement.pinned ? (
            <span className="announce-pin">
              <Pin size={13} />
              מוצמד
            </span>
          ) : null}
          <span className="announce-scope">
            {announcement.scope === 'city' ? (
              <>
                <Users size={13} />
                כל העיר
              </>
            ) : (
              <>
                <Landmark size={13} />
                {announcement.shul_name ?? 'בית כנסת'}
              </>
            )}
          </span>
        </span>
        <span className="announce-card-title">{announcement.title}</span>
        {!compact && announcement.excerpt ? (
          <span className="announce-card-excerpt">{announcement.excerpt}</span>
        ) : null}
        <span className="announce-card-foot">
          <CalendarDays size={13} aria-hidden="true" />
          <span>{formatDateOnly(announcement.publish_at)}</span>
          {announcement.expires_at ? (
            <>
              <span className="dot-sep" aria-hidden="true" />
              <span>בתוקף עד {formatDateOnly(announcement.expires_at)}</span>
            </>
          ) : null}
          <span className="announce-read">קריאה <span aria-hidden="true">←</span></span>
        </span>
      </span>
    </button>
  );
}

export function AnnouncementModal({
  announcement,
  onClose,
}: {
  announcement: PublicAnnouncement | null;
  onClose: () => void;
}) {
  if (!announcement) return null;
  return (
    <Modal
      open={!!announcement}
      onClose={onClose}
      title={announcement.title}
      size="lg"
      icon={<Megaphone size={20} />}
      subtitle={
        <span className="announce-modal-meta">
          <Badge tone="brand" className="badge-plain">
            {ANNOUNCEMENT_TYPE_META[announcement.type].label}
          </Badge>
          {announcement.pinned ? (
            <span className="announce-pin"><Pin size={13} /> מוצמד</span>
          ) : null}
          <span className="meta-item">
            {announcement.scope === 'city' ? <><Users size={14} /> לכל תושבי העיר</> : <><Landmark size={14} /> {announcement.shul_name}</>}
          </span>
          <span className="meta-item">
            <CalendarDays size={14} />
            פורסם ב־{formatDateTime(announcement.publish_at, true)}
          </span>
          {announcement.expires_at ? (
            <span className="meta-item">בתוקף עד {formatDateOnly(announcement.expires_at)}</span>
          ) : null}
        </span>
      }
    >
      <div className="rich-content" dangerouslySetInnerHTML={{ __html: announcement.body_html }} />
    </Modal>
  );
}
