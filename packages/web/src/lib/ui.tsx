import type { ReactNode } from 'react';
import type { PlanStatus } from '@rowtrace/core';

export type NodeBadge =
  PlanStatus | 'running' | 'error' | 'draft' | 'approved' | 'changed' | 'pending' | 'done';

const BADGE: Record<NodeBadge, [string, string]> = {
  fresh: ['bg-ok-soft text-ok-text', 'bg-ok'],
  done: ['bg-ok-soft text-ok-text', 'bg-ok'],
  approved: ['bg-ok-soft text-ok-text', 'bg-ok'],
  stale: ['bg-warn-soft text-warn-text', 'bg-warn'],
  blocked: ['bg-kind-source-soft text-muted', 'bg-[#B5B1A8]'],
  running: ['bg-cobalt-soft text-cobalt-dark animate-pulse', 'bg-cobalt'],
  pending: ['bg-cobalt-soft text-cobalt-dark', 'bg-cobalt'],
  error: ['bg-bad-soft text-bad', 'bg-bad'],
  draft: ['bg-kind-llm-soft text-kind-llm', 'bg-kind-llm'],
  changed: ['bg-kind-llm-soft text-kind-llm', 'bg-kind-llm'],
};

/** Status dot colour for a badge kind (sidebar rows, plan summary). */
export function dotClass(kind: NodeBadge): string {
  return BADGE[kind][1];
}

export function Badge({ kind, children }: { kind: NodeBadge; children?: ReactNode }) {
  const [tone, dot] = BADGE[kind];
  return (
    <span className={`badge ${tone}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {children ?? (kind === 'changed' ? 'draft' : kind)}
    </span>
  );
}

/** Step and dataset kinds: icon, label and tile colours shared by canvas, sidebar and inspector. */
export const KINDS: Record<string, { icon: string; label: string; tile: string; swatch: string }> =
  {
    source: {
      icon: 'file',
      label: 'Dataset',
      tile: 'bg-kind-source-soft text-kind-source',
      swatch: 'bg-[#9C9890]',
    },
    sql: {
      icon: 'database',
      label: 'SQL',
      tile: 'bg-kind-sql-soft text-kind-sql',
      swatch: 'bg-[#3F63C7]',
    },
    transform: {
      icon: 'wand',
      label: 'Transform',
      tile: 'bg-kind-transform-soft text-kind-transform',
      swatch: 'bg-[#2F8A7E]',
    },
    llm: {
      icon: 'sparkles',
      label: 'LLM',
      tile: 'bg-kind-llm-soft text-kind-llm',
      swatch: 'bg-[#7A5BC4]',
    },
    export: {
      icon: 'download',
      label: 'Export',
      tile: 'bg-kind-export-soft text-kind-export',
      swatch: 'bg-[#B7792A]',
    },
  };

export function KindTile({ type, size = 'sm' }: { type: string; size?: 'sm' | 'md' }) {
  const k = KINDS[type] ?? { icon: 'file', tile: 'bg-kind-source-soft text-kind-source' };
  return (
    <span className={`icon-tile ${k.tile} ${size === 'md' ? 'h-6 w-6 rounded-[7px]' : 'h-5 w-5'}`}>
      <Icon name={k.icon} className={size === 'md' ? 'h-[13px] w-[13px]' : 'h-3 w-3'} />
    </span>
  );
}

/** The rowtrace mark: rows on a grid, two inputs traced into one output. */
export function Logo({ className = 'h-[22px] w-[22px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="7" r="2" fill="#D6D3CC" />
      <circle cx="25" cy="7" r="2" fill="#D6D3CC" />
      <circle cx="7" cy="16" r="2" fill="#D6D3CC" />
      <circle cx="16" cy="25" r="2" fill="#D6D3CC" />
      <circle cx="25" cy="25" r="2" fill="#D6D3CC" />
      <path
        d="M7 7 16 16M7 25 16 16M16 16H25"
        fill="none"
        stroke="#3459D1"
        strokeWidth={2.6}
        strokeLinecap="round"
      />
      <circle cx="7" cy="7" r="3.4" fill="#3459D1" />
      <circle cx="7" cy="25" r="3.4" fill="#3459D1" />
      <circle cx="16" cy="16" r="3.4" fill="#3459D1" />
      <circle cx="25" cy="16" r="3.8" fill="#3459D1" />
    </svg>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 p-6 text-center text-muted">
      <div className="font-medium text-ink">{title}</div>
      {children && <div className="max-w-md text-[12px]">{children}</div>}
    </div>
  );
}

export function Field({
  label,
  children,
  help,
}: {
  label: string;
  children: ReactNode;
  help?: ReactNode;
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {help && <span className="mt-1 block text-[11px] text-muted">{help}</span>}
    </label>
  );
}

export function formatCost(v: number | null | undefined): string {
  if (v === null || v === undefined) return 'unknown';
  if (v === 0) return '$0';
  return v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`;
}

export function formatNumber(v: number | null | undefined): string {
  return v === null || v === undefined ? '-' : v.toLocaleString();
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Tiny inline icons (stroke based) so no icon font or CDN is needed. */
export function Icon({ name, className = 'h-3.5 w-3.5' }: { name: string; className?: string }) {
  const paths: Record<string, string> = {
    play: 'M6 4l14 8-14 8z',
    plus: 'M12 5v14M5 12h14',
    file: 'M14 3H6v18h12V7zM14 3v4h4',
    database:
      'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    wand: 'M4 20L16 8M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1zM19 11l.7 1.3L21 13l-1.3.7L19 15l-.7-1.3L17 13l1.3-.7z',
    sparkles:
      'M12 3l1.8 4.7L18 9.5l-4.2 1.8L12 16l-1.8-4.7L6 9.5l4.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
    download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
    settings:
      'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
    check: 'M5 12l5 5L20 7',
    x: 'M6 6l12 12M18 6L6 18',
    trash: 'M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7zM12 15a3 3 0 100-6 3 3 0 000 6z',
    shield: 'M12 3l8 3v6c0 5-3.4 8.4-8 9-4.6-.6-8-4-8-9V6z',
    git: 'M6 3v12M18 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM18 9a9 9 0 01-9 9',
    stop: 'M6 6h12v12H6z',
    home: 'M3 11l9-8 9 8M5 10v10h14V10',
    report: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
    chevron: 'M6 9l6 6 6-6',
    fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    key: 'M15 7a4 4 0 11-3.9 4.9L3 20v-3h3v-3h3l1.1-1.1A4 4 0 0115 7z',
  };
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] ?? paths.file} />
    </svg>
  );
}
