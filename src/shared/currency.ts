export function formatINR(value: number): string {
  const amount = Number.isFinite(value) ? Math.max(0, value) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}
