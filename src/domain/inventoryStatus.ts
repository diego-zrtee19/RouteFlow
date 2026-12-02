export const lowStockLimit = 3;

export function inventoryStatus(product: {
  stock: number;
  isActive: boolean;
  lowStockThreshold?: number;
}) {
  if (!product.isActive) return "inactive";
  if (product.stock === 0) return "empty";
  const threshold =
    Number.isSafeInteger(product.lowStockThreshold) && Number(product.lowStockThreshold) >= 0
      ? Number(product.lowStockThreshold)
      : lowStockLimit;
  if (product.stock <= threshold) return "low";
  return "available";
}
