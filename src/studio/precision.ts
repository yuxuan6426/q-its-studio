// Preserve the distinction between display rounding and an exact endpoint.
export const precision = (p: number) =>
  p === 1
    ? '1'
    : p > 1 - 1e-12
      ? '≈ 1'
      : p > 1 - 5e-5
        ? '> 0.9999'
        : p > 0 && p < 0.00005
          ? '< 0.0001'
          : p.toFixed(4)
export function percentText(p: number, d = 1) {
  const unit = 10 ** -d
  if (p > 0 && p < 1 && 100 * p < unit / 2) return '<' + unit.toFixed(d) + '%'
  if (p < 1 && p > 0 && (1 - p) * 100 < unit / 2) return '>' + (100 - unit).toFixed(d) + '%'
  return (100 * p).toFixed(d) + '%'
}
