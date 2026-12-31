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

export function HistoryIcon({ size = 15 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.7" />
      <path d="M4 4v4.7h4.7" />
      <path d="M12 8v4l3 2" />
    </svg>
  );
}

export function SettingsIcon({ size = 15 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="4" y1="7" x2="20" y2="7" />
      <circle cx="9" cy="7" r="2" fill="var(--tray)" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <circle cx="15" cy="12" r="2" fill="var(--tray)" />
      <line x1="4" y1="17" x2="20" y2="17" />
      <circle cx="11" cy="17" r="2" fill="var(--tray)" />
    </svg>
  );
}

export function FilterIcon({ size = 15 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="3 5 21 5 14 13 14 19 10 21 10 13 3 5" />
    </svg>
  );
}

export function CloseIcon({ size = 15 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <line x1="6" y1="6" x2="18" y2="18" />
      <line x1="18" y1="6" x2="6" y2="18" />
    </svg>
  );
}

export function PinIcon({ size = 13, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

export function CopyIcon({ size = 13 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function LocateIcon({ size = 13 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      <line x1="12" y1="2" x2="12" y2="5" />
      <line x1="12" y1="19" x2="12" y2="22" />
      <line x1="2" y1="12" x2="5" y2="12" />
      <line x1="19" y1="12" x2="22" y2="12" />
    </svg>
  );
}

export function DownloadIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12" />
      <path d="M7 11l5 5 5-5" />
      <path d="M4 20h16" />
    </svg>
  );
}

export function SpecimenBadgeGlyph({ kind }: { kind: string }) {
  switch (kind) {
    case 'paragraph':
      return <span>P</span>;
    case 'image':
    case 'background_image':
      return <span>IMG</span>;
    case 'svg':
      return <span>SVG</span>;
    case 'link':
      return <span>LNK</span>;
    case 'quote':
      return <span>QTE</span>;
    case 'code':
      return <span>COD</span>;
    case 'table':
      return <span>TBL</span>;
    case 'list':
      return <span>LST</span>;
    case 'control':
      return <span>BTN</span>;
    case 'caption':
      return <span>CAP</span>;
    case 'media':
      return <span>AV</span>;
    default:
      return <span>{kind.slice(0, 3).toUpperCase()}</span>;
  }
}

const GLYPHS = {
  everything: 'M4 6h16M4 12h16M4 18h16',
  text: 'M5 6h14M12 6v13',
  images: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
  links: 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
  colors: 'M12 3s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z',
  type: 'M4 19l5-14 5 14M6 14h6M16 13a3 3 0 013 3v3M19 16a2 2 0 100 3',
  theme: 'M12 3a9 9 0 100 18zM12 3a9 9 0 010 18',
  page: 'M6 3h9l4 4v14H6zM14 3v5h5',
  stop: 'M7 7h10v10H7z',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  zip: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  hide: 'M3 3l18 18M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7',
  undo: 'M9 7l-5 5 5 5M4 12h11a5 5 0 010 10',
  css: 'M8 4C5 4 7 12 4 12c3 0 1 8 4 8M16 4c3 0 1 8 4 8-3 0-1 8-4 8',
};

export type GlyphName = keyof typeof GLYPHS;

export function Glyph({ name, size = 16 }: IconProps & { name: GlyphName }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={GLYPHS[name]} />
    </svg>
  );
}
