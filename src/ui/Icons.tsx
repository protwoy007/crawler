import React from 'react';

interface IconProps {
  size?: number;
}

export function SpiderMark({ size = 18 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="12" y1="1.5" x2="12" y2="5" stroke="#E8B84B" />
      <ellipse cx="12" cy="9" rx="3.4" ry="4.1" fill="#1E3034" stroke="currentColor" />
      <line x1="9.2" y1="8.8" x2="14.8" y2="8.8" stroke="#E8B84B" strokeWidth="1.1" />
      <circle cx="12" cy="15.2" r="2.2" fill="#1E3034" stroke="currentColor" />
      <path d="M10 14L6 11L3.5 13.5" />
      <path d="M9.8 15.2L5.5 16L3 19" />
      <path d="M10.4 16.5L7.5 19.5L6.5 22" />
      <path d="M14 14L18 11L20.5 13.5" />
      <path d="M14.2 15.2L18.5 16L21 19" />
      <path d="M13.6 16.5L16.5 19.5L17.5 22" />
    </svg>
  );
}

export function HistoryIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.7" />
      <path d="M4 4v4.7h4.7" />
      <path d="M12 8v4l3 2" />
    </svg>
  );
}

export function SettingsIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="4" y1="7" x2="20" y2="7" />
      <circle cx="9" cy="7" r="2" fill="var(--tray)" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <circle cx="15" cy="12" r="2" fill="var(--tray)" />
      <line x1="4" y1="17" x2="20" y2="17" />
      <circle cx="11" cy="17" r="2" fill="var(--tray)" />
    </svg>
  );
}

export function CloseIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <line x1="6" y1="6" x2="18" y2="18" />
      <line x1="18" y1="6" x2="6" y2="18" />
    </svg>
  );
}

export function SpecimenBadgeGlyph({ kind }: { kind: string }) {
  switch (kind) {
    case 'paragraph':
      return <span>¶</span>;
    case 'image':
    case 'background_image':
      return <span>img</span>;
    case 'svg':
      return <span>svg</span>;
    case 'link':
      return <span>link</span>;
    case 'quote':
      return <span>“ ”</span>;
    case 'code':
      return <span>{'<>'}</span>;
    case 'table':
      return <span>tbl</span>;
    case 'list':
      return <span>•</span>;
    case 'control':
      return <span>btn</span>;
    case 'caption':
      return <span>cap</span>;
    case 'media':
      return <span>av</span>;
    default:
      return <span>{kind}</span>;
  }
}
