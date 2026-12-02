// ============================================================================
// Quotation PDF Data Service — MIS SARL
// Retrieves all data needed for PDF generation from Neon PostgreSQL.
// NEVER exposes supplier prices, commissions or exchange rates to output.
// ============================================================================

import { getQuotationById, QuotationRecord, QuotationLineItem } from "@/lib/db/quotations";
import { siteConfig } from "@/app/config/site";
import {
  MAX_QUOTATION_IMAGE_BYTES,
  detectImageFormatFromBytes,
  extractMockBlobPathname,
  getMockBlob,
  validateQuotationBlobImageUrl,
  type AllowedQuotationImageMimeType,
} from "@/lib/blob";

import {
  DEFAULT_COMPANY_WEBSITE,
  type CompanyInfo as SharedCompanyInfo,
} from "./mis-document-layout";

export interface CompanyInfo extends SharedCompanyInfo {
  logoPath: string;
}

export interface ClientInfo {
  name: string;
  code: string;
  email: string | null;
  phone: string | null;
  billingAddress: string | null;
  taxId: string | null;
}

export interface QuotationLineForPdf {
  lineNumber: number;
  brand?: string | null;
  brandImageBytes?: Uint8Array | null;
  brandImageMimeType?: AllowedQuotationImageMimeType | null;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  lineSubtotal: number;
}

export interface QuotationPdfData {
  company: CompanyInfo;
  client: ClientInfo;
  reference: string;
  clientRfqNumber: string | null;
  rfqNumber?: string | null;
  docType: "QUOTATION" | "PROFORMA";
  documentDate: string;
  validityDate: string;
  currency: string;
  paymentTerms: string | null;
  deliveryLeadTime: string | null;
  notes: string | null;
  status: string;
  lines: QuotationLineForPdf[];
  subtotal: number;
  globalDiscountPercent: number;
  globalDiscountAmount: number;
  vatRate: number;
  vatAmount: number;
  total: number;
  createdByName: string | null;
}

export async function fetchQuotationLineImage(
  rawUrl: string | null | undefined,
  lineNumber: number
): Promise<{
  bytes: Uint8Array;
  mimeType: AllowedQuotationImageMimeType;
} | null> {
  if (!rawUrl || !rawUrl.trim()) return null;

  const urlCheck = validateQuotationBlobImageUrl(rawUrl);
  if (!urlCheck.valid) {
    console.warn(`[Quotation PDF Line ${lineNumber}] Image URL validation rejected:`, urlCheck.error);
    return null;
  }

  const mockPathname = extractMockBlobPathname(urlCheck.url);
  if (mockPathname) {
    const entry = getMockBlob(mockPathname);
    if (!entry) {
      console.warn(`[Quotation PDF Line ${lineNumber}] In-memory mock image not found:`, mockPathname);
      return null;
    }
    return { bytes: entry.bytes, mimeType: entry.contentType };
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(urlCheck.url, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(30000),
        cache: "no-store",
      });

      if (!res.ok) {
        console.warn(`[Quotation PDF Line ${lineNumber}] Image fetch failed with HTTP ${res.status} (${res.statusText})`);
        return null;
      }

      const contentLengthHeader = res.headers.get("content-length");
      if (contentLengthHeader) {
        const declaredSize = Number(contentLengthHeader);
        if (Number.isFinite(declaredSize) && declaredSize > MAX_QUOTATION_IMAGE_BYTES) {
          console.warn(`[Quotation PDF Line ${lineNumber}] Image exceeds max allowed size via Content-Length (${declaredSize} bytes).`);
          return null;
        }
      }

      const arrayBuffer = await res.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_QUOTATION_IMAGE_BYTES) {
        console.warn(`[Quotation PDF Line ${lineNumber}] Downloaded image size invalid (${bytes.byteLength} bytes).`);
        return null;
      }

      const detectedMime = detectImageFormatFromBytes(bytes);
      if (!detectedMime) {
        console.warn(`[Quotation PDF Line ${lineNumber}] Downloaded bytes failed JPEG/PNG magic signature check.`);
        return null;
      }

      return { bytes, mimeType: detectedMime };
    } catch (err) {
      if (attempt === 2) {
        console.warn(
          `[Quotation PDF Line ${lineNumber}] Failed to fetch line brand image after 2 attempts:`,
          err instanceof Error ? err.message : "Unknown error"
        );
        return null;
      }
    }
  }

  return null;
}

/**
 * Retrieves and structures quotation data for PDF generation.
 * Uses ONLY the persisted quotation snapshots — never recalculates from supplier data.
 */
export async function getQuotationPdfData(
  quotationId: string
): Promise<QuotationPdfData | null> {
  const record: QuotationRecord | null = await getQuotationById(quotationId);
  if (!record) return null;

  // Company info matching MIS SARL reference template (RFQ-KICO-14319 OQ)
  const company: CompanyInfo = {
    name: "MARC INGINEERING SERVICE SARL",
    rccm: siteConfig.legal.rccm || "CD/LSH/RCCM/26.B-00277",
    impotNumber: "A2609081A",
    address: `${siteConfig.address.line}, ${siteConfig.address.country}`,
    city: `${siteConfig.address.city}, ${siteConfig.address.region}`,
    country: siteConfig.address.country,
    phones: siteConfig.phones && siteConfig.phones.length > 0
      ? [...siteConfig.phones]
      : ["+243 992224458", "+243 900041696"],
    email: siteConfig.email || "messarl2023@gmail.com",
    website: DEFAULT_COMPANY_WEBSITE,
    bankInfo:
      "BANK name : FIRST BANK RDC SA | SWIFT code : BICDCDKI | RIB: 00014 - 25000 – 2032105587015 | Branch : LUBUMBASHI/R.D.Congo",
    logoPath: "/images/logo.png",
  };

  // Client info from database record
  const client: ClientInfo = {
    name: record.clientName ?? "Unknown Customer",
    code: record.clientCode ?? "",
    email: (record as QuotationRecord & { clientEmail?: string }).clientEmail ?? null,
    phone: (record as QuotationRecord & { clientPhone?: string }).clientPhone ?? null,
    billingAddress:
      (record as QuotationRecord & { clientBillingAddress?: string }).clientBillingAddress ?? null,
    taxId: null,
  };

  // Map line items — snapshot values only, never supplier data
  const lines: QuotationLineForPdf[] = await Promise.all(
    (record.items ?? []).map(
      async (item: QuotationLineItem): Promise<QuotationLineForPdf> => {
        const fetchedImage = await fetchQuotationLineImage(item.brandImageUrl, item.lineNumber);
        const trimmedBrand = item.brand?.trim() ? item.brand.trim() : null;
        return {
          lineNumber: item.lineNumber,
          brand: trimmedBrand,
          brandImageBytes: fetchedImage?.bytes ?? null,
          brandImageMimeType: fetchedImage?.mimeType ?? null,
          description: item.description,
          unit: item.unit,
          quantity: item.quantity,
          unitPrice: item.unitPrice, // unit_price_snapshot
          discountPercent: item.discountPercent ?? 0,
          lineSubtotal: item.lineSubtotal,
        };
      }
    )
  );

  const rec = record as unknown as Record<string, unknown>;
  const rawRfq =
    record.clientRfqNumber ??
    rec.client_rfq_number ??
    rec.rfqNumber ??
    rec.rfq ??
    null;
  const clientRfqNumber = typeof rawRfq === "string" ? rawRfq.trim() : null;

  return {
    company,
    client,
    reference: record.internalReference,
    clientRfqNumber,
    rfqNumber: clientRfqNumber,
    docType: record.docType,
    documentDate: record.documentDate,
    validityDate: record.validityDate,
    currency: record.currency,
    paymentTerms: record.paymentTerms,
    deliveryLeadTime: record.deliveryLeadTime,
    notes: record.notes,
    status: record.status,
    lines,
    // Persisted totals
    subtotal: record.subtotal,
    globalDiscountPercent: record.globalDiscountPercent ?? 0,
    globalDiscountAmount: record.globalDiscountAmount ?? 0,
    vatRate: record.vatRate,
    vatAmount: record.vatAmount,
    total: record.total,
    createdByName: record.createdByName ?? null,
  };
}
