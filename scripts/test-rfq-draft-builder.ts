import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOrderedQuotationDraftLines,
  type EditableRFQReviewLine,
  type RFQCatalogItemData,
} from "../lib/rfq-draft-builder";

function makeReviewLine(
  overrides: Partial<EditableRFQReviewLine> = {},
): EditableRFQReviewLine {
  return {
    sourceLineNumber: 1,
    pageNumber: 1,
    designation: "VALVE, BUTTERFLY",
    description: "DN100 PN16 ductile iron",
    quantity: 4,
    rawUnit: "EA",
    unitCode: "EA",
    unitMatchWarning: null,
    confidence: "high",
    extractionNotes: null,
    status: "MATCHED",
    needsReviewReason: null,
    candidates: [],
    includedInQuote: true,
    resolutionMode: "LINK_EXISTING",
    linkedItemId: "item-1",
    linkedSkuRef: "SKU-0001",
    linkedDesignation: "VALVE, BUTTERFLY",
    possibleMatchConfirmed: false,
    addToCatalog: false,
    supplyPrice: "",
    quotedPrice: "",
    createError: null,
    duplicateSuggestion: null,
    ...overrides,
  };
}

test("buildOrderedQuotationDraftLines maps brandName and catalogImageUrl for linked items", () => {
  const catalogMap = new Map<string, RFQCatalogItemData>([
    [
      "item-1",
      {
        supplyPrice: 120,
        quotedPrice: 210,
        brandName: "  KSB  ",
        catalogImageUrl: "https://example.public.blob.vercel-storage.com/items/valve.png",
      },
    ],
  ]);

  const drafts = buildOrderedQuotationDraftLines([makeReviewLine()], catalogMap);

  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].itemId, "item-1");
  assert.equal(drafts[0].brand, "KSB");
  assert.equal(
    drafts[0].brandImageUrl,
    "https://example.public.blob.vercel-storage.com/items/valve.png",
  );
  // Preserves existing description combination and Priority 1 pricing
  assert.equal(drafts[0].description, "VALVE, BUTTERFLY — DN100 PN16 ductile iron");
  assert.equal(drafts[0].supplyPrice, 120);
  assert.equal(drafts[0].unitPrice, 0);
  assert.equal(drafts[0].commissionPercent, null);
});

test("buildOrderedQuotationDraftLines falls back to empty brand and null image when missing", () => {
  const catalogMap = new Map<string, RFQCatalogItemData>([
    [
      "item-no-brand",
      {
        supplyPrice: null,
        quotedPrice: 350,
        brandName: null,
        catalogImageUrl: null,
      },
    ],
    [
      "item-blank-brand",
      {
        supplyPrice: 80,
        quotedPrice: null,
        brandName: "   ",
        catalogImageUrl: null,
      },
    ],
  ]);

  const drafts = buildOrderedQuotationDraftLines(
    [
      makeReviewLine({ sourceLineNumber: 1, linkedItemId: "item-no-brand" }),
      makeReviewLine({ sourceLineNumber: 2, linkedItemId: "item-blank-brand" }),
    ],
    catalogMap,
  );

  assert.equal(drafts[0].brand, "");
  assert.equal(drafts[0].brandImageUrl, null);
  // Priority 2 pricing preserved
  assert.equal(drafts[0].supplyPrice, 0);
  assert.equal(drafts[0].unitPrice, 350);
  assert.equal(drafts[0].commissionPercent, 0);

  assert.equal(drafts[1].brand, "");
  assert.equal(drafts[1].brandImageUrl, null);
  // Priority 1 pricing preserved
  assert.equal(drafts[1].supplyPrice, 80);
  assert.equal(drafts[1].unitPrice, 0);
  assert.equal(drafts[1].commissionPercent, null);
});

test("buildOrderedQuotationDraftLines does not invent brand or image for unlinked lines", () => {
  const catalogMap = new Map<string, RFQCatalogItemData>([
    [
      "item-1",
      {
        supplyPrice: 100,
        quotedPrice: 175,
        brandName: "Schneider",
        catalogImageUrl: "https://example.public.blob.vercel-storage.com/items/breaker.jpg",
      },
    ],
  ]);

  const drafts = buildOrderedQuotationDraftLines(
    [
      makeReviewLine({
        sourceLineNumber: 1,
        status: "NEW",
        resolutionMode: "CREATE_NEW",
        linkedItemId: "item-1",
      }),
      makeReviewLine({
        sourceLineNumber: 2,
        status: "NEW",
        resolutionMode: "CREATE_NEW",
        linkedItemId: undefined,
      }),
    ],
    catalogMap,
  );

  assert.equal(drafts.length, 2);
  for (const draft of drafts) {
    assert.equal(draft.itemId, undefined);
    assert.equal(draft.brand, "");
    assert.equal(draft.brandImageUrl, null);
    assert.equal(draft.supplyPrice, 0);
    assert.equal(draft.unitPrice, 0);
    assert.equal(draft.commissionPercent, null);
  }
});
