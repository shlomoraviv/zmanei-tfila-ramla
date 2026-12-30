import { useId } from 'react';
import { cx } from '../lib/format';

const PALETTES: Array<{ from: string; to: string; sun: string; glow: string }> = [
  { from: '#0d4f57', to: '#0a3238', sun: '#e4b558', glow: '#3e8e92' },
  { from: '#2c3f63', to: '#16233d', sun: '#eccb7a', glow: '#6079a8' },
  { from: '#5a3a4f', to: '#32202e', sun: '#f1c074', glow: '#a7728f' },
  { from: '#1f5a48', to: '#103228', sun: '#e9c56c', glow: '#57a085' },
  { from: '#6b4a2c', to: '#3a2716', sun: '#f5d28a', glow: '#b98b5c' },
  { from: '#1f4b70', to: '#10273f', sun: '#f0cf85', glow: '#5b93bc' },
  { from: '#4a3d6e', to: '#27203f', sun: '#efc27a', glow: '#8d7fbd' },
  { from: '#3f5b3a', to: '#20301e', sun: '#edc771', glow: '#84a77c' },
];

export function CoverArt({
  imageUrl,
  imageAlt,
  name,
  seed,
  className,
  priority,
}: {
  imageUrl?: string | null;
  imageAlt?: string;
  name: string;
  seed: number;
  className?: string;
  priority?: boolean;
}) {
  const gradientId = useId().replace(/:/g, '');
  const palette = PALETTES[(Math.max(1, seed) - 1) % PALETTES.length];

  if (imageUrl) {
    return (
      <div className={cx('cover-art has-image', className)}>
        <img
          src={imageUrl}
          alt={imageAlt || name}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
        />
      </div>
    );
  }

  return (
    <div className={cx('cover-art is-placeholder', className)} role="img" aria-label={`איור נוי עבור ${name}`}>
      <svg viewBox="0 0 480 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0" stopColor={palette.glow} />
            <stop offset="0.55" stopColor={palette.from} />
            <stop offset="1" stopColor={palette.to} />
          </linearGradient>
        </defs>
        <rect width="480" height="260" fill={`url(#${gradientId})`} />
        <circle cx="352" cy="92" r="66" fill={palette.sun} opacity="0.08" />
        <circle cx="352" cy="92" r="42" fill={palette.sun} opacity="0.14" />
        <circle cx="352" cy="92" r="27" fill={palette.sun} opacity="0.92" />
        <g fill="#ffffff" opacity="0.055">
          <rect x="48" y="84" width="70" height="112" />
          <rect x="22" y="112" width="46" height="84" />
          <rect x="392" y="118" width="60" height="78" />
          <rect x="330" y="146" width="86" height="50" />
        </g>
        <g opacity="0.24" fill="none" stroke="#ffffff" strokeWidth="2">
          <path d="M96 196v-56c0-31 25-56 56-56s56 25 56 56v56" />
          <path d="M110 196v-54c0-23 19-42 42-42s42 19 42 42v54" />
          <path d="M180 196v-40h32v40" />
        </g>
        <g opacity="0.32">
          <path d="M0 214c72-24 142-24 214-4 82 22 176 24 266-2v52H0z" fill={palette.to} />
          <path d="M0 232c90-18 174-12 256 4 72 14 152 12 224-4v28H0z" fill="#071e22" opacity="0.55" />
        </g>
        <g fill="#ffffff" opacity="0.5">
          <circle cx="70" cy="48" r="2" />
          <circle cx="112" cy="34" r="1.4" />
          <circle cx="410" cy="50" r="2" />
          <circle cx="298" cy="38" r="1.4" />
          <circle cx="444" cy="88" r="1.4" />
        </g>
        <g opacity="0.55">
          <path d="M240 196V96" stroke={palette.sun} strokeWidth="2" strokeLinecap="round" />
          <path d="M240 110c-14-2-22-10-24-22 14 1 22 9 24 22z" fill={palette.sun} opacity="0.8" />
        </g>
      </svg>
    </div>
  );
}
