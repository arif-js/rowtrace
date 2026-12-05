export function fmtCost(v: number | null | undefined): string {
  if (v === null || v === undefined) return 'unknown';
  if (v === 0) return '$0';
  return v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`;
}
