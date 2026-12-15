"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { validateCatalogBlobImageUrl } from "@/lib/blob";
import { logAudit } from "@/lib/db/audit";
import { parseUserNumber } from "@/lib/number-format";
import {
  searchItems,
  searchItemsPaginated,
  getItemById,
  createItem,
  updateItem,
  deleteItem,
  addItemIdentifier,
  deleteItemIdentifier,
  syncItemClientCodes,
  addSupplierOffer,
  upsertExchangeRate,
  findOrCreateBrand,
  type ItemsSortOption,
  type PaginatedItemsResult,
} from "@/lib/db/items";

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export async function searchItemsAction(
  q: string,
  filters?: {
    categoryId?: string;
    brandId?: string;
    supplierId?: string;
    currencyCode?: string;
  }
) {
  await requireSession(["SUPER_ADMIN", "ADMIN", "PRICE_COLLECTOR"]);
  try {
    const items = await searchItems(q, filters);
    return { success: true, items };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Search failed.",
      items: [],
    };
  }
}

export async function searchItemsPaginatedAction(
  q: string,
  options?: {
    categoryId?: string;
    brandId?: string;
    supplierId?: string;
    currencyCode?: string;
    page?: number;
    pageSize?: number;
    sort?: ItemsSortOption;
  }
): Promise<
  | ({ success: true } & PaginatedItemsResult)
  | {
      success: false;
      error: string;
      items: [];
      totalCount: 0;
      page: 1;
      pageSize: number;
      totalPages: 1;
    }
> {
  await requireSession(["SUPER_ADMIN", "ADMIN", "PRICE_COLLECTOR"]);
  try {
    const result = await searchItemsPaginated(q, {
      ...options,
      activeOnly: true,
    });
    return { success: true, ...result };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Search failed.",
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: options?.pageSize ?? 25,
      totalPages: 1,
    };
  }
}

// ---------------------------------------------------------------------------
// Get Single Item with Full Detail
// ---------------------------------------------------------------------------

export async function getItemAction(id: string) {
  await requireSession(["SUPER_ADMIN", "ADMIN", "PRICE_COLLECTOR"]);
  try {
    const item = await getItemById(id);
    if (!item) return { success: false, error: "Item not found." };
    return { success: true, item };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to load item detail.",
    };
  }
}

// ---------------------------------------------------------------------------
// Create Item
// ---------------------------------------------------------------------------

export async function createItemAction(data: {
  designation: string;
  description: string;
  categoryId?: string;
  brandName?: string;
  manufacturerPartNumber?: string;
  unitCode?: string;
  supplyPrice?: number | null;
  quotedPrice?: number | null;
  vatIncluded?: boolean;
  catalogImageUrl?: string | null;
  specs?: Record<string, string>;
  // Optional first supplier offer
  offer?: {
    supplierId: string;
    supplierItemCode?: string;
    currencyCode: string;
    currency?: string;
    unitPrice?: number;
    supplyPrice?: number;
    vatIncluded?: boolean;
    vatRate?: number | null;
    leadTimeDays?: number;
    minOrderQty?: number;
    quotedOn?: string;
    offerDate?: string;
    validUntil?: string;
    notes?: string;
  };
  // Optional client codes
  clientCodes?: Array<{ clientId: string; value: string }>;
}) {
  const session = await requireSession(["SUPER_ADMIN", "ADMIN"]);

  if (data.supplyPrice !== undefined && data.supplyPrice !== null) {
    const check = parseUserNumber(data.supplyPrice, { allowNegative: false, allowZero: true });
    if (!check.ok) return { success: false, error: `Supply Price: ${check.error}` };
  }
  if (data.quotedPrice !== undefined && data.quotedPrice !== null) {
    const check = parseUserNumber(data.quotedPrice, { allowNegative: false, allowZero: true });
    if (!check.ok) return { success: false, error: `Quoted Price: ${check.error}` };
  }

  if (!data.designation?.trim()) {
    return { success: false, error: "Short designation is required." };
  }
  if (!data.description?.trim()) {
    return { success: false, error: "Full description is required." };
  }
  if (!data.unitCode?.trim()) {
    return { success: false, error: "Unit is required." };
  }

  if (data.supplyPrice !== undefined && data.supplyPrice !== null) {
    const check = parseUserNumber(data.supplyPrice, { allowNegative: false, allowZero: true });
    if (!check.ok) return { success: false, error: `Supply Price: ${check.error}` };
  }
  if (data.quotedPrice !== undefined && data.quotedPrice !== null) {
    const check = parseUserNumber(data.quotedPrice, { allowNegative: false, allowZero: true });
    if (!check.ok) return { success: false, error: `Quoted Price: ${check.error}` };
  }
  if (data.offer) {
    const p = data.offer.supplyPrice ?? data.offer.unitPrice;
    if (p !== undefined && p !== null) {
      const check = parseUserNumber(p, { allowNegative: false, allowZero: true });
      if (!check.ok) return { success: false, error: `Supplier Offer Price: ${check.error}` };
    }
  }

  try {
    // Resolve brand
    let brandId: string | undefined;
    if (data.brandName?.trim()) {
      const brand = await findOrCreateBrand(data.brandName.trim());
      brandId = brand.id;
    }

    const offerPrice = data.offer
      ? data.offer.supplyPrice ?? data.offer.unitPrice ?? null
      : null;

    const initialSupplyPrice =
      data.supplyPrice !== undefined && data.supplyPrice !== null
        ? data.supplyPrice
        : (offerPrice !== null && offerPrice >= 0 ? offerPrice : null);

    let normalizedCatalogImageUrl: string | null = null;
    if (typeof data.catalogImageUrl === "string" && data.catalogImageUrl.trim().length > 0) {
      const imgCheck = validateCatalogBlobImageUrl(data.catalogImageUrl);
      if (!imgCheck.valid) {
        return { success: false, error: imgCheck.error };
      }
      normalizedCatalogImageUrl = imgCheck.url;
    }

    const item = await createItem({
      designation: data.designation,
      description: data.description,
      categoryId: data.categoryId,
      brandId,
      manufacturerPartNumber: data.manufacturerPartNumber,
      unitCode: data.unitCode,
      supplyPrice: initialSupplyPrice,
      quotedPrice: data.quotedPrice,
      vatIncluded: data.vatIncluded,
      catalogImageUrl: normalizedCatalogImageUrl,
      specs: data.specs,
    });

    // Add client codes
    if (data.clientCodes) {
      for (const cc of data.clientCodes) {
        if (cc.value?.trim()) {
          await addItemIdentifier({
            itemId: item.id,
            kind: "CLIENT_CODE",
            clientId: cc.clientId,
            value: cc.value,
          });
        }
      }
    }

    // Add first supplier offer
    if (data.offer && data.offer.supplierId && offerPrice !== null && offerPrice >= 0) {
      await addSupplierOffer({
        itemId: item.id,
        supplierId: data.offer.supplierId,
        supplierItemCode: data.offer.supplierItemCode,
        currencyCode: data.offer.currencyCode || data.offer.currency || "USD",
        currency: data.offer.currency || data.offer.currencyCode || "USD",
        unitPrice: offerPrice,
        supplyPrice: offerPrice,
        vatIncluded: data.offer.vatIncluded,
        vatRate: data.offer.vatRate,
        leadTimeDays: data.offer.leadTimeDays,
        minOrderQty: data.offer.minOrderQty,
        quotedOn: data.offer.quotedOn || data.offer.offerDate,
        offerDate: data.offer.offerDate || data.offer.quotedOn,
        validUntil: data.offer.validUntil,
        notes: data.offer.notes,
        userId: session.id,
      });
    }

    await logAudit({
      userId: session.id,
      action: "ITEM_CREATED",
      entityType: "ITEM",
      entityId: item.id,
      details: { skuRef: item.skuRef, designation: item.designation },
    });

    revalidatePath("/dashboard/items");
    revalidatePath("/dashboard/quotes/new");
    const fullItem = (await getItemById(item.id)) || item;
    return { success: true, item: fullItem };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to create item.";
    return { success: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// Update Item
// ---------------------------------------------------------------------------

export async function updateItemAction(
  itemId: string,
  data: {
    designation?: string;
    description?: string;
    categoryId?: string | null;
    brandName?: string | null;
    manufacturerPartNumber?: string | null;
    unitCode?: string | null;
    supplyPrice?: number | null;
    quotedPrice?: number | null;
    vatIncluded?: boolean;
    catalogImageUrl?: string | null;
    specs?: Record<string, string>;
    isActive?: boolean;
  }
) {
  const session = await requireSession(["SUPER_ADMIN", "ADMIN"]);

  if (data.supplyPrice !== undefined && data.supplyPrice !== null) {
    const check = parseUserNumber(data.supplyPrice, { allowNegative: false, allowZero: true });
    if (!check.ok) return { success: false, error: `Supply Price: ${check.error}` };
  }
  if (data.quotedPrice !== undefined && data.quotedPrice !== null) {
    const check = parseUserNumber(data.quotedPrice, { allowNegative: false, allowZero: true });
    if (!check.ok) return { success: false, error: `Quoted Price: ${check.error}` };
  }

  try {
    let brandId: string | null | undefined = undefined;
    if (data.brandName !== undefined) {
      if (data.brandName?.trim()) {
        const brand = await findOrCreateBrand(data.brandName.trim());
        brandId = brand.id;
      } else {
        brandId = null;
      }
    }

    let normalizedCatalogImageUrl: string | null | undefined = undefined;
    if (data.catalogImageUrl !== undefined) {
      if (data.catalogImageUrl === null || data.catalogImageUrl.trim() === "") {
        normalizedCatalogImageUrl = null;
      } else {
        const imgCheck = validateCatalogBlobImageUrl(data.catalogImageUrl);
        if (!imgCheck.valid) {
          return { success: false, error: imgCheck.error };
        }
        normalizedCatalogImageUrl = imgCheck.url;
      }
    }

    const updated = await updateItem(itemId, {
      designation: data.designation,
      description: data.description,
      categoryId: data.categoryId,
      brandId,
      manufacturerPartNumber: data.manufacturerPartNumber,
      unitCode: data.unitCode,
      supplyPrice: data.supplyPrice,
      quotedPrice: data.quotedPrice,
      vatIncluded: data.vatIncluded,
      catalogImageUrl: normalizedCatalogImageUrl,
      specs: data.specs,
      isActive: data.isActive,
    });

    if (!updated) return { success: false, error: "Item not found." };

    await logAudit({
      userId: session.id,
      action: "ITEM_UPDATED",
      entityType: "ITEM",
      entityId: itemId,
      details: data,
    });

    revalidatePath("/dashboard/items");
    revalidatePath("/dashboard/quotes/new");
    const fullItem = (await getItemById(itemId)) || updated;
    return { success: true, item: fullItem };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to update item.";
    return { success: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// Delete Item
// ---------------------------------------------------------------------------

export async function deleteItemAction(itemId: string) {
  const session = await requireSession(["SUPER_ADMIN", "ADMIN"]);

  try {
    const result = await deleteItem(itemId);
    if (!result.success) return result;

    await logAudit({
      userId: session.id,
      action: "ITEM_DELETED",
      entityType: "ITEM",
      entityId: itemId,
      details: {},
    });

    revalidatePath("/dashboard/items");
    return { success: true };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to delete item.";
    return { success: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// Add supplier offer
// ---------------------------------------------------------------------------

export async function addSupplierOfferAction(
  itemId: string,
  data: {
    supplierId: string;
    supplierItemCode?: string;
    currencyCode?: string;
    currency?: string;
    unitPrice?: number;
    supplyPrice?: number;
    vatIncluded?: boolean;
    vatRate?: number | null;
    leadTimeDays?: number;
    minOrderQty?: number;
    quotedOn?: string;
    offerDate?: string;
    validUntil?: string;
    notes?: string;
  }
) {
  const session = await requireSession(["SUPER_ADMIN", "ADMIN"]);

  if (data.supplyPrice !== undefined && data.supplyPrice !== null) {
    const check = parseUserNumber(data.supplyPrice, { allowNegative: false, allowZero: true });
    if (!check.ok) return { success: false, error: `Supply Price: ${check.error}` };
  }
  if (data.unitPrice !== undefined && data.unitPrice !== null) {
    const check = parseUserNumber(data.unitPrice, { allowNegative: false, allowZero: true });
    if (!check.ok) return { success: false, error: `Unit Price: ${check.error}` };
  }

  if (!data.supplierId) {
    return { success: false, error: "Supplier is required." };
  }
  const curr = data.currencyCode || data.currency || "USD";
  const price = data.supplyPrice ?? data.unitPrice ?? 0;
  if (price < 0) {
    return { success: false, error: "Price must be ≥ 0." };
  }

  try {
    const offer = await addSupplierOffer({
      itemId,
      ...data,
      currencyCode: curr,
      unitPrice: price,
      supplyPrice: price,
      userId: session.id,
    });

    await logAudit({
      userId: session.id,
      action: "SUPPLIER_OFFER_ADDED",
      entityType: "ITEM",
      entityId: itemId,
      details: { supplierId: data.supplierId, unitPrice: price },
    });

    revalidatePath("/dashboard/items");
    const fullItem = await getItemById(itemId);
    return { success: true, offer, item: fullItem };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to add supplier offer.";
    return { success: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// Add / remove identifier
// ---------------------------------------------------------------------------

export async function addItemIdentifierAction(data: {
  itemId: string;
  kind: "CLIENT_CODE" | "GTIN" | "ALT_MPN";
  clientId?: string;
  value: string;
}) {
  await requireSession(["SUPER_ADMIN", "ADMIN"]);
  try {
    const identifier = await addItemIdentifier(data);
    revalidatePath("/dashboard/items");
    return { success: true, identifier };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to add identifier.";
    return { success: false, error: message };
  }
}

export async function deleteItemIdentifierAction(identifierId: string) {
  await requireSession(["SUPER_ADMIN", "ADMIN"]);
  try {
    await deleteItemIdentifier(identifierId);
    revalidatePath("/dashboard/items");
    return { success: true };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to remove identifier.";
    return { success: false, error: message };
  }
}

export async function syncItemClientCodesAction(
  itemId: string,
  clientCodes: Array<{ id?: string; clientId: string; value: string }>,
) {
  const session = await requireSession(["SUPER_ADMIN", "ADMIN"]);
  try {
    await syncItemClientCodes(itemId, clientCodes);
    await logAudit({
      userId: session.id,
      action: "ITEM_IDENTIFIERS_SYNCED",
      entityType: "ITEM",
      entityId: itemId,
      details: {
        clientCodeCount: clientCodes.filter((c) => c.value.trim()).length,
      },
    });
    revalidatePath("/dashboard/items");
    revalidatePath("/dashboard/quotes/new");
    const fullItem = await getItemById(itemId);
    if (!fullItem) return { success: false, error: "Item not found." };
    return { success: true, item: fullItem };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to update client codes.";
    return { success: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// Exchange rates
// ---------------------------------------------------------------------------

export async function upsertExchangeRateAction(data: {
  currencyCode: string;
  nUnitsPerUsd: number; // user enters "1 USD = N CDF" → store 1/N
  effectiveOn: string;
  note?: string;
}) {
  const session = await requireSession(["SUPER_ADMIN"]);

  if (!data.currencyCode) {
    return { success: false, error: "Currency is required." };
  }
  if (data.currencyCode === "USD") {
    return { success: false, error: "USD rate is always 1 and cannot be changed." };
  }
  if (!Number.isFinite(data.nUnitsPerUsd) || data.nUnitsPerUsd <= 0) {
    return { success: false, error: "Rate must be a positive finite number." };
  }

  const rateToUsd = 1 / data.nUnitsPerUsd;

  try {
    const rate = await upsertExchangeRate({
      currencyCode: data.currencyCode,
      rateToUsd,
      effectiveOn: data.effectiveOn,
      note: data.note,
      userId: session.id,
    });

    await logAudit({
      userId: session.id,
      action: "EXCHANGE_RATE_UPDATED",
      entityType: "SETTING",
      entityId: data.currencyCode,
      details: { nUnitsPerUsd: data.nUnitsPerUsd, rateToUsd },
    });

    revalidatePath("/dashboard/settings");
    revalidatePath("/dashboard/items");
    return { success: true, rate };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to update exchange rate.";
    return { success: false, error: message };
  }
}
