export function formatCompactTokens(tokens) {
  const n = Number(tokens) || 0;
  if (n <= 0) return '0';
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}