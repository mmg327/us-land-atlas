export function fmtUsd(v: number | null | undefined, compact = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (compact) {
    if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
    if (Math.abs(v) >= 10_000) return `$${Math.round(v / 1_000)}k`;
    if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(1)}k`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: v < 100 ? 2 : 0,
  }).format(v);
}

export function fmtPct(v: number | null | undefined, signed = false, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = signed && v > 0 ? '+' : '';
  return `${sign}${v.toFixed(digits)}%`;
}

export function fmtInt(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return new Intl.NumberFormat('en-US').format(Math.round(v));
}

export function adjustForInflation(
  nominal: number | null | undefined,
  year: number,
  cpi: Record<string, number>,
  baseYear: number,
  useReal: boolean
): number | null {
  if (nominal === null || nominal === undefined || !Number.isFinite(nominal)) return null;
  if (!useReal) return nominal;
  const cur = cpi[String(year)];
  const base = cpi[String(baseYear)];
  if (!cur || !base) return nominal;
  return nominal * (base / cur);
}
