/**
 * Formats a numeric or string artwork price into US Dollars ($).
 * Prevents double currency symbols and preserves exact numeric values.
 */
export function formatUsdPrice(price) {
  if (price === null || price === undefined || price === '') return null;
  const cleaned = String(price).replace(/[$,\s]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: Number.isInteger(num) ? 0 : 2,
  }).format(num);
}
