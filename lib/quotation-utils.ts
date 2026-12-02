// ============================================================================
// Quotation Shared Utilities (Safe for both Server and Client Components)
// ============================================================================

export function isQuotationEditable(
  status?: string | null
): boolean {
  return (
    status === "DRAFT" ||
    status === "SUBMITTED" ||
    status === "EXPIRED" ||
    status === "REJECTED"
  );
}

export function roundToTwoDecimals(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function validateGlobalDiscountPercent(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return 0;
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error("Global discount percentage must be a valid number.");
  }
  if (num < 0 || num > 100) {
    throw new Error("Global discount percentage must be between 0 and 100.");
  }
  const rounded = roundToTwoDecimals(num);
  if (Math.abs(num - rounded) > 1e-9) {
    throw new Error("Global discount percentage can have at most 2 decimal places.");
  }
  return rounded;
}

export interface DocumentFinancialSummary {
  grossSubtotal: number;
  globalDiscountPercent: number;
  globalDiscountAmount: number;
  netSubtotal: number;
  vatAmount: number;
  grandTotal: number;
}

export function computeDocumentFinancials(params: {
  grossSubtotal: number;
  globalDiscountPercent: number;
  vatRate: number;
  overrideDiscountAmount?: number;
}): DocumentFinancialSummary {
  const grossSubtotal = roundToTwoDecimals(Math.max(0, params.grossSubtotal));
  const globalDiscountPercent = roundToTwoDecimals(
    Math.min(100, Math.max(0, params.globalDiscountPercent))
  );
  const rawDiscount =
    params.overrideDiscountAmount !== undefined
      ? params.overrideDiscountAmount
      : grossSubtotal * (globalDiscountPercent / 100);
  const globalDiscountAmount = roundToTwoDecimals(
    Math.min(grossSubtotal, Math.max(0, rawDiscount))
  );
  const netSubtotal = roundToTwoDecimals(grossSubtotal - globalDiscountAmount);
  const vatAmount = roundToTwoDecimals(netSubtotal * (params.vatRate / 100));
  const grandTotal = roundToTwoDecimals(netSubtotal + vatAmount);

  return {
    grossSubtotal,
    globalDiscountPercent,
    globalDiscountAmount,
    netSubtotal,
    vatAmount,
    grandTotal,
  };
}

