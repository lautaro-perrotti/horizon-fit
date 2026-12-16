export const commercialConfig = Object.freeze({
  transferDiscountPercent: 10,
});

export function calculateTransferPrice(price) {
  const numericPrice = Number(price);
  if (!Number.isFinite(numericPrice) || numericPrice < 0) return null;
  const multiplier = 1 - commercialConfig.transferDiscountPercent / 100;
  return Math.round(numericPrice * multiplier * 100) / 100;
}
