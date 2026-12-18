"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Trash2,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Search,
  X,
  Package,
  Pencil,
  ImagePlus,
  Loader2,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { ClientRecord } from "@/lib/db/clients";
import {
  ItemRecord,
  CategoryRecord,
  BrandRecord,
  UnitRecord,
} from "@/lib/db/items";
import type { SupplierRecord } from "@/lib/db/suppliers";
import {
  createQuotationAction,
  updateQuotationAction,
  getNextQuotationReferenceAction,
} from "@/actions/quotations";
import { formatUSD } from "@/lib/formatters";
import { USNumberInput } from "@/components/dashboard/ui/us-number-input";
import { QuotationPdfActions } from "@/components/dashboard/quotation-pdf-actions";
import { NewItemDialog } from "@/components/dashboard/new-item-dialog";
import { ResponsiveModal } from "@/components/dashboard/ui/responsive-modal";
import {
  computeDocumentFinancials,
  isQuotationEditable,
} from "@/lib/quotation-utils";
import {
  addDaysToIsoDate,
  diffIsoCalendarDays,
  getTodayLocalDate,
  toIsoDateSlice,
} from "@/lib/date-utils";
import type { QuotationRecord, QuotationLineItem } from "@/lib/db/quotations";
import type { QuotationDraftLineInput } from "@/lib/rfq-import-types";

interface QuotationWizardProps {
  clients: ClientRecord[];
  items: ItemRecord[];
  categories?: CategoryRecord[];
  brands?: BrandRecord[];
  units?: UnitRecord[];
  suppliers?: SupplierRecord[];
  preselectedClientId?: string;
  // Edit mode
  mode?: "create" | "edit";
  initialQuotation?: QuotationRecord;
  initialLines?: QuotationLineItem[];
  // Optional prefill from RFQ Import Assistant (create mode)
  initialDraftLines?: QuotationDraftLineInput[];
  initialRfqNumber?: string;
  onCatalogItemSaved?: (item: ItemRecord) => void;
  onBack?: () => void;
  backLabel?: string;
}

interface LineItemDraft {
  _key: string;
  itemId?: string;
  brand: string;
  brandImageUrl: string | null;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number; // Client quoted price ($)
  supplyPrice: number; // Purchase / supplier cost ($)
  discountPercent: number;
  commissionPercent: number | null; // null = use global commission
  // Snapshot fields preserved during edit
  _supplierPriceSnapshot?: number | null;
  _supplierCurrencySnapshot?: string | null;
  _supplierVatIncludedSnapshot?: boolean | null;
  _supplierVatRateSnapshot?: number | null;
  _exchangeRateSnapshot?: number | null;
  _baseCostUsdSnapshot?: number | null;
  _supplierOfferId?: string | null;
}

type CatalogItemDialogState =
  | { mode: "create"; lineKey: string }
  | { mode: "edit"; lineKey: string; itemId: string }
  | null;

const MAX_CLIENT_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png"]);
let draftKeyCounter = 0;

function createDraftKey(): string {
  draftKeyCounter += 1;
  return `draft-${Date.now()}-${draftKeyCounter}`;
}

function isAllowedImageFile(file: File): boolean {
  if (ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    return true;
  }
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png")
  );
}

// ── Helpers for Client Tag ────────────────────────────────────────────────────

function getClientTag(client?: ClientRecord): string {
  if (!client) return "CLIENT";
  const upperName = (client.name || "").toUpperCase();
  const upperCode = (client.code || "").toUpperCase();
  if (upperName.includes("KICO") || upperCode.includes("KICO")) return "KICO";
  if (upperName.includes("CHEMAF") || upperCode.includes("CHEMAF"))
    return "CHEMAF";
  if (upperName.includes("KAMOA") || upperCode.includes("KAMOA"))
    return "KAMOA";
  return client.code
    ? client.code.replace(/[^A-Za-z0-9]/g, "")
    : (client.name.split(" ")[0] || "CLIENT").toUpperCase();
}

// ── Searchable Combobox for Pre-registered Catalog Items ─────────────────────

function CatalogItemCombobox({
  items,
  selectedItemId,
  onSelect,
  onCreateNewItem,
  onEditItem,
}: {
  items: ItemRecord[];
  selectedItemId?: string;
  onSelect: (item: ItemRecord | null) => void;
  onCreateNewItem?: () => void;
  onEditItem?: (item: ItemRecord) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedItem = items.find((i) => i.id === selectedItemId);

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filtered = useMemo(() => {
    if (!searchTerm.trim()) return items.slice(0, 8);
    const q = searchTerm.toLowerCase();
    return items
      .filter((it) => {
        const des = (it.designation || "").toLowerCase();
        const desc = (it.description || "").toLowerCase();
        const mpn = (it.manufacturerPartNumber || "").toLowerCase();
        const sku = (it.skuRef || "").toLowerCase();
        const brand = (it.brandName || "").toLowerCase();
        const identMatch = (it.identifiers ?? []).some((ident) =>
          (ident.value || "").toLowerCase().includes(q),
        );
        return (
          des.includes(q) ||
          desc.includes(q) ||
          mpn.includes(q) ||
          sku.includes(q) ||
          brand.includes(q) ||
          identMatch
        );
      })
      .slice(0, 10);
  }, [items, searchTerm]);

  return (
    <div ref={containerRef} className="relative mt-1">
      {selectedItem ? (
        <div className="flex items-center justify-between gap-2 h-9 w-full rounded-xl border border-primary/30 bg-primary/5 px-2.5 text-xs">
          <div className="flex items-center gap-1.5 overflow-hidden">
            <span className="font-mono text-[10px] font-black bg-primary/10 text-primary px-1.5 py-0.5 rounded shrink-0">
              {selectedItem.skuRef}
            </span>
            <span className="font-semibold text-foreground truncate">
              {selectedItem.designation || selectedItem.description}
            </span>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {onEditItem && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsOpen(false);
                  onEditItem(selectedItem);
                }}
                className="p-1 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors shrink-0 cursor-pointer"
                title="Edit catalog item"
                aria-label="Edit catalog item"
              >
                <Pencil className="size-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onSelect(null);
                setSearchTerm("");
                setIsOpen(true);
              }}
              className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0 cursor-pointer"
              title="Deselect item"
              aria-label="Deselect item"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setIsOpen(true);
            }}
            onFocus={() => setIsOpen(true)}
            placeholder="Search name, code, MPN..."
            className="h-9 w-full rounded-xl border border-border bg-card pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      )}

      {isOpen && !selectedItem && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-64 w-full max-w-[calc(100vw-3rem)] sm:min-w-[320px] overflow-auto rounded-xl border border-border bg-popover p-1.5 shadow-xl backdrop-blur-md">
          {filtered.length === 0 ? (
            <div className="py-4 px-3 text-center text-xs text-muted-foreground space-y-2.5">
              <Package className="size-6 mx-auto text-muted-foreground/40" />
              <p>No matching items</p>
              {searchTerm.trim().length > 0 && onCreateNewItem && (
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    setSearchTerm("");
                    onCreateNewItem();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition-colors shadow-xs cursor-pointer"
                >
                  <Plus className="size-3.5" /> Create New Item
                </button>
              )}
            </div>
          ) : (
            filtered.map((it) => {
              const buyPrice = it.supplyPrice ?? it.cheapestOfferUsd;
              const sellPrice = it.quotedPrice ?? buyPrice;
              return (
                <div
                  key={it.id}
                  onClick={() => {
                    onSelect(it);
                    setIsOpen(false);
                    setSearchTerm("");
                  }}
                  className="flex flex-col gap-0.5 rounded-lg p-2.5 text-xs hover:bg-secondary cursor-pointer transition-colors border-b border-border/40 last:border-b-0"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-foreground truncate">
                      {it.designation || it.description}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground shrink-0 font-bold bg-secondary px-1.5 py-0.5 rounded">
                      {it.skuRef}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground mt-0.5">
                    <span className="truncate">
                      {it.brandName ? `${it.brandName} ` : ""}
                      {it.manufacturerPartNumber
                        ? `[MPN: ${it.manufacturerPartNumber}]`
                        : ""}
                    </span>
                    <div className="flex items-center gap-2.5 shrink-0 font-mono">
                      {buyPrice != null && (
                        <span className="text-muted-foreground text-[10px]">
                          Buy: {formatUSD(buyPrice)}
                        </span>
                      )}
                      {sellPrice != null ? (
                        <span className="font-bold text-primary">
                          Sell: {formatUSD(sellPrice)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground text-[10px]">
                          (No price)
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

// ── Main QuotationWizard Component ──────────────────────────────────────────

export function QuotationWizard({
  clients,
  items,
  categories = [],
  brands = [],
  units = [],
  suppliers = [],
  preselectedClientId,
  mode = "create",
  initialQuotation,
  initialLines,
  initialDraftLines,
  initialRfqNumber,
  onCatalogItemSaved,
  onBack,
  backLabel,
}: QuotationWizardProps) {
  const router = useRouter();
  const isEdit = mode === "edit" && !!initialQuotation;

  // Local catalog items state so newly created or edited items appear immediately without reload
  const [catalogItems, setCatalogItems] = useState<ItemRecord[]>(items);
  const [catalogItemDialog, setCatalogItemDialog] =
    useState<CatalogItemDialogState>(null);
  const [itemCreatedNotice, setItemCreatedNotice] = useState<string | null>(
    null,
  );
  const canCreateCatalogItem = categories.length > 0 && units.length > 0;

  // Selected Client
  const [clientId, setClientId] = useState(
    isEdit
      ? (initialQuotation?.clientId ??
          preselectedClientId ??
          clients[0]?.id ??
          "")
      : preselectedClientId || clients[0]?.id || "",
  );

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === clientId) || clients[0],
    [clients, clientId],
  );

  const clientTag = useMemo(
    () => getClientTag(selectedClient),
    [selectedClient],
  );

  // Reference Number REF N° — locked in edit mode, fetched from server in create mode try to fix error
  const [internalRef, setInternalRef] = useState<string>(() => {
    if (isEdit && initialQuotation) {
      return initialQuotation.internalReference;
    }
    return "";
  });
  const [isFetchingRef, setIsFetchingRef] = useState(
    !isEdit && Boolean(clientId),
  );

  // On mount (create mode): fetch the next suggested reference from the server
  useEffect(() => {
    if (!isEdit && clientId) {
      let cancelled = false;
      getNextQuotationReferenceAction(clientId)
        .then((res) => {
          if (!cancelled && res.success && res.reference) {
            setInternalRef(res.reference);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setIsFetchingRef(false);
          }
        });
      return () => {
        cancelled = true;
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Client RFQ Number — in edit mode, extract just the numeric part
  const [rfqNumber, setRfqNumber] = useState<string>(() => {
    if (isEdit && initialQuotation?.clientRfqNumber) {
      const full = initialQuotation.clientRfqNumber;
      // Strip prefix RFQ-TAG- and suffix OQ to get the raw number
      const stripped = full
        .replace(/^RFQ-[A-Z0-9]+-/i, "")
        .replace(/\s*OQ$/i, "");
      return stripped;
    }
    if (!isEdit && initialRfqNumber) {
      return initialRfqNumber.trim();
    }
    return "";
  });

  // Full RFQ format computed: RFQ-[TAG]-[NUM] OQ
  const fullRfq = useMemo(() => {
    const trimmed = rfqNumber.trim();
    if (!trimmed) return "";
    if (trimmed.toUpperCase().startsWith("RFQ-")) return trimmed;
    return `RFQ-${clientTag}-${trimmed} OQ`;
  }, [rfqNumber, clientTag]);

  // Track latest async reference preview request to prevent stale responses overriding current client
  const refRequestSeq = useRef(0);
  const isEligibleForClientEdit =
    !isEdit || isQuotationEditable(initialQuotation?.status ?? "DRAFT");
  const [showClientChangeConfirm, setShowClientChangeConfirm] = useState(false);

  // Handle client selection change: update REF N° preview from server without consuming sequence
  const handleClientChange = (newClientId: string) => {
    setClientId(newClientId);
    const reqId = ++refRequestSeq.current;

    if (isEdit && initialQuotation) {
      if (newClientId === initialQuotation.clientId) {
        setInternalRef(initialQuotation.internalReference);
        setIsFetchingRef(false);
        return;
      }
      if (newClientId) {
        setIsFetchingRef(true);
        getNextQuotationReferenceAction(newClientId)
          .then((res) => {
            if (refRequestSeq.current !== reqId) return;
            if (res.success && res.reference) {
              setInternalRef(res.reference);
            }
          })
          .finally(() => {
            if (refRequestSeq.current === reqId) {
              setIsFetchingRef(false);
            }
          });
      }
      return;
    }

    if (!isEdit && newClientId) {
      setIsFetchingRef(true);
      getNextQuotationReferenceAction(newClientId)
        .then((res) => {
          if (refRequestSeq.current !== reqId) return;
          if (res.success && res.reference) {
            setInternalRef(res.reference);
          }
        })
        .finally(() => {
          if (refRequestSeq.current === reqId) {
            setIsFetchingRef(false);
          }
        });
    }
  };

  const [docType, setDocType] = useState<"QUOTATION" | "PROFORMA">(
    isEdit && initialQuotation ? initialQuotation.docType : "QUOTATION",
  );
  const [documentDate, setDocumentDate] = useState<string>(() =>
    isEdit && initialQuotation
      ? toIsoDateSlice(initialQuotation.documentDate) || getTodayLocalDate()
      : getTodayLocalDate(),
  );
  const [validityDate, setValidityDate] = useState<string>(() => {
    if (isEdit && initialQuotation) {
      const existingVal = toIsoDateSlice(initialQuotation.validityDate);
      if (existingVal) return existingVal;
      const doc =
        toIsoDateSlice(initialQuotation.documentDate) || getTodayLocalDate();
      return addDaysToIsoDate(doc, 30);
    }
    return addDaysToIsoDate(getTodayLocalDate(), 30);
  });
  const [validityDays, setValidityDays] = useState<number>(() => {
    if (isEdit && initialQuotation) {
      const doc = toIsoDateSlice(initialQuotation.documentDate);
      const val = toIsoDateSlice(initialQuotation.validityDate);
      const diff = doc && val ? diffIsoCalendarDays(doc, val) : null;
      return diff !== null && diff >= 0 ? diff : 30;
    }
    return 30;
  });
  const [vatRate, setVatRate] = useState(
    isEdit && initialQuotation ? (initialQuotation.vatRate ?? 16) : 16,
  );
  const [globalDiscountPercent, setGlobalDiscountPercent] = useState<number>(
    isEdit && initialQuotation
      ? (initialQuotation.globalDiscountPercent ?? 0)
      : 0,
  );
  const [globalDiscountValid, setGlobalDiscountValid] = useState(true);
  const [globalCommission, setGlobalCommission] = useState(
    isEdit && initialQuotation
      ? (initialQuotation.defaultCommissionPercent ?? 75)
      : 75,
  );
  const [paymentTerms, setPaymentTerms] = useState(
    isEdit && initialQuotation
      ? (initialQuotation.paymentTerms ?? "30 jours fin de mois")
      : "30 jours fin de mois",
  );
  const [deliveryLeadTime, setDeliveryLeadTime] = useState(
    isEdit && initialQuotation
      ? (initialQuotation.deliveryLeadTime ?? "EX-STOCK")
      : "EX-STOCK",
  );
  const [notes, setNotes] = useState(
    isEdit && initialQuotation ? (initialQuotation.notes ?? "") : "",
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [savedQuotation, setSavedQuotation] = useState<{
    id: string;
    reference: string;
    isEdit: boolean;
  } | null>(null);

  // Build initial line items from initialLines (edit mode), initialDraftLines (RFQ import), or a blank row
  const [lines, setLines] = useState<LineItemDraft[]>(() => {
    if (isEdit && initialLines && initialLines.length > 0) {
      return initialLines.map((il, idx) => ({
        _key: `init-${idx}-${il.id ?? il.lineNumber}`,
        itemId: il.itemId ?? undefined,
        brand: il.brand ?? "",
        brandImageUrl: il.brandImageUrl ?? null,
        description: il.description,
        unit: il.unit,
        quantity: il.quantity,
        unitPrice: il.unitPrice,
        // Use snapshot supply price if available
        supplyPrice: il.baseCostUsdSnapshot ?? il.supplierPriceSnapshot ?? 0,
        discountPercent: il.discountPercent ?? 0,
        commissionPercent: il.commissionPercentSnapshot ?? null,
        // Carry snapshot fields for preservation
        _supplierPriceSnapshot: il.supplierPriceSnapshot ?? null,
        _supplierCurrencySnapshot: il.supplierCurrencySnapshot ?? null,
        _supplierVatIncludedSnapshot: il.supplierVatIncludedSnapshot ?? null,
        _supplierVatRateSnapshot: il.supplierVatRateSnapshot ?? null,
        _exchangeRateSnapshot: il.exchangeRateSnapshot ?? null,
        _baseCostUsdSnapshot: il.baseCostUsdSnapshot ?? null,
        _supplierOfferId: il.supplierOfferId ?? null,
      }));
    }
    if (!isEdit && initialDraftLines && initialDraftLines.length > 0) {
      return initialDraftLines.map((dl, idx) => ({
        _key: `rfq-draft-${idx}-${createDraftKey()}`,
        itemId: dl.itemId,
        brand: dl.brand ?? "",
        brandImageUrl: dl.brandImageUrl ?? null,
        description: dl.description,
        unit: dl.unit,
        quantity: dl.quantity,
        unitPrice: dl.unitPrice ?? 0,
        supplyPrice: dl.supplyPrice ?? 0,
        discountPercent: dl.discountPercent ?? 0,
        commissionPercent: dl.commissionPercent ?? null,
      }));
    }
    return [
      {
        _key: "init-0",
        brand: "",
        brandImageUrl: null,
        description: "",
        unit: "Pce",
        quantity: 1,
        unitPrice: 0,
        supplyPrice: 0,
        discountPercent: 0,
        commissionPercent: null,
      },
    ];
  });

  // Transient UI state for per-line brand/product image uploads (keyed by line._key)
  const [lineUploads, setLineUploads] = useState<
    Record<string, { uploading: boolean; error: string | null }>
  >({});
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const isAnyLineUploading = useMemo(
    () => Object.values(lineUploads).some((u) => u.uploading),
    [lineUploads],
  );

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        _key: createDraftKey(),
        brand: "",
        brandImageUrl: null,
        description: "",
        unit: "Pce",
        quantity: 1,
        unitPrice: 0,
        supplyPrice: 0,
        discountPercent: 0,
        commissionPercent: null,
      },
    ]);
  };

  const removeLine = (index: number) => {
    if (lines.length === 1) return;
    const removedKey = lines[index]?._key;
    setLines((prev) => prev.filter((_, i) => i !== index));
    if (removedKey) {
      setLineUploads((prev) => {
        if (!(removedKey in prev)) return prev;
        const next = { ...prev };
        delete next[removedKey];
        return next;
      });
    }
  };

  const moveLine = (index: number, direction: "up" | "down") => {
    setLines((prev) => {
      const targetIndex = direction === "up" ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const temp = next[index];
      next[index] = next[targetIndex];
      next[targetIndex] = temp;
      return next;
    });
  };

  const updateLine = <K extends keyof LineItemDraft>(
    index: number,
    field: K,
    value: LineItemDraft[K],
  ) => {
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        return { ...line, [field]: value };
      }),
    );
  };

  const applyCatalogItemToLine = (
    line: LineItemDraft,
    item: ItemRecord | null,
  ): LineItemDraft => {
    if (!item) {
      return {
        ...line,
        itemId: undefined,
      };
    }
    const buyPrice = item.supplyPrice ?? item.cheapestOfferUsd ?? 0;
    const effectiveComm = line.commissionPercent ?? globalCommission;
    // Use stored quoted price if available, otherwise compute from commission
    const sellPrice =
      item.quotedPrice ??
      (buyPrice > 0 ? buyPrice * (1 + effectiveComm / 100) : buyPrice);
    return {
      ...line,
      itemId: item.id,
      brand: item.brandName?.trim() || "",
      brandImageUrl: item.catalogImageUrl ?? null,
      description: item.designation
        ? `${item.designation} — ${item.description}`
        : item.description,
      unit: item.unitCode || "EA",
      unitPrice: sellPrice,
      supplyPrice: buyPrice,
    };
  };

  const handleSelectCatalogItem = (index: number, item: ItemRecord | null) => {
    setLines((prev) =>
      prev.map((line, i) =>
        i === index ? applyCatalogItemToLine(line, item) : line,
      ),
    );
  };

  const handleCatalogItemSaved = (
    savedItem: ItemRecord,
    savedMode: "create" | "edit",
  ) => {
    const previousItem = catalogItems.find(
      (existing) => existing.id === savedItem.id,
    );

    if (savedMode === "edit") {
      setCatalogItems((prev) =>
        prev.map((item) => (item.id === savedItem.id ? savedItem : item)),
      );
      const prevCatalogImageUrl = previousItem?.catalogImageUrl ?? null;
      setLines((prev) =>
        prev.map((line) => {
          if (line.itemId !== savedItem.id) return line;
          const refreshed = applyCatalogItemToLine(line, savedItem);
          const lineImage = line.brandImageUrl ?? null;
          const hasManualImage =
            lineImage !== null && lineImage !== prevCatalogImageUrl;
          const hasSupplierSnapshot = Boolean(
            line._supplierOfferId || line._supplierCurrencySnapshot,
          );
          return {
            ...refreshed,
            brandImageUrl: hasManualImage
              ? line.brandImageUrl
              : refreshed.brandImageUrl,
            supplyPrice: hasSupplierSnapshot
              ? line.supplyPrice
              : refreshed.supplyPrice,
            _supplierPriceSnapshot: hasSupplierSnapshot
              ? line._supplierPriceSnapshot
              : null,
            _baseCostUsdSnapshot: hasSupplierSnapshot
              ? line._baseCostUsdSnapshot
              : null,
          };
        }),
      );
      setCatalogItemDialog(null);
      onCatalogItemSaved?.(savedItem);
      setItemCreatedNotice(
        "Catalog item updated and quotation line synchronized.",
      );
      return;
    }

    setCatalogItems((prev) => [
      savedItem,
      ...prev.filter((existing) => existing.id !== savedItem.id),
    ]);
    if (catalogItemDialog?.mode === "create") {
      const targetLineKey = catalogItemDialog.lineKey;
      setLines((prev) =>
        prev.map((line) =>
          line._key === targetLineKey
            ? applyCatalogItemToLine(line, savedItem)
            : line,
        ),
      );
    }
    setCatalogItemDialog(null);
    onCatalogItemSaved?.(savedItem);
    setItemCreatedNotice(
      "Item successfully created and added to the quotation.",
    );
  };

  useEffect(() => {
    if (!itemCreatedNotice) return;
    const timer = setTimeout(() => setItemCreatedNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [itemCreatedNotice]);

  const handleLineImageUpload = async (lineKey: string, file: File | null) => {
    if (!file) return;

    if (!isAllowedImageFile(file)) {
      setLineUploads((prev) => ({
        ...prev,
        [lineKey]: {
          uploading: false,
          error: "Format d'image non accepté (JPEG ou PNG uniquement).",
        },
      }));
      return;
    }

    if (file.size === 0) {
      setLineUploads((prev) => ({
        ...prev,
        [lineKey]: { uploading: false, error: "Aucun fichier sélectionné." },
      }));
      return;
    }

    if (file.size > MAX_CLIENT_IMAGE_BYTES) {
      setLineUploads((prev) => ({
        ...prev,
        [lineKey]: {
          uploading: false,
          error: "Image trop volumineuse (4 MB maximum).",
        },
      }));
      return;
    }

    setLineUploads((prev) => ({
      ...prev,
      [lineKey]: { uploading: true, error: null },
    }));

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (isEdit && initialQuotation?.id) {
        formData.append("quotationId", initialQuotation.id);
      }

      const res = await fetch("/api/quotations/line-image", {
        method: "POST",
        body: formData,
      });

      const payload = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };

      if (!res.ok || !payload.url) {
        setLineUploads((prev) => ({
          ...prev,
          [lineKey]: {
            uploading: false,
            error: payload.error || "Échec du téléversement de l'image.",
          },
        }));
        return;
      }

      const uploadedUrl = payload.url;
      setLines((prev) =>
        prev.map((l) =>
          l._key === lineKey ? { ...l, brandImageUrl: uploadedUrl } : l,
        ),
      );
      setLineUploads((prev) => ({
        ...prev,
        [lineKey]: { uploading: false, error: null },
      }));
    } catch {
      setLineUploads((prev) => ({
        ...prev,
        [lineKey]: {
          uploading: false,
          error: "Échec du téléversement de l'image.",
        },
      }));
    }
  };

  const handleRemoveLineImage = (lineKey: string) => {
    setLines((prev) =>
      prev.map((l) => (l._key === lineKey ? { ...l, brandImageUrl: null } : l)),
    );
    setLineUploads((prev) => ({
      ...prev,
      [lineKey]: { uploading: false, error: null },
    }));
  };

  const scrollToTop = () => {
    const main = document.getElementById("dashboard-main-content");
    if (main) {
      main.scrollTo({ top: 0, behavior: "smooth" });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // ── Financial Calculations ────────────────────────────────────────────────
  const totalPurchaseCost = lines.reduce((sum, line) => {
    const qty = Math.max(0, line.quantity || 0);
    const buy = Math.max(0, line.supplyPrice || 0);
    return sum + qty * buy;
  }, 0);

  const subtotalSelling = lines.reduce((sum, line) => {
    const qty = Math.max(0, line.quantity || 0);
    const price = Math.max(0, line.unitPrice || 0);
    const disc = Math.min(100, Math.max(0, line.discountPercent || 0));
    return sum + qty * price * (1 - disc / 100);
  }, 0);

  const financials = computeDocumentFinancials({
    grossSubtotal: subtotalSelling,
    globalDiscountPercent: globalDiscountPercent ?? 0,
    vatRate,
  });
  const globalDiscountAmount = financials.globalDiscountAmount;
  const netSubtotal = financials.netSubtotal;
  const grossMargin = netSubtotal - totalPurchaseCost;
  const marginPercent =
    totalPurchaseCost > 0 ? (grossMargin / totalPurchaseCost) * 100 : 0;

  const vatAmount = financials.vatAmount;
  const grandTotal = financials.grandTotal;

  // ── Submit ────────────────────────────────────────────────────────────────
  const executeSubmit = async () => {
    const validLines = lines.filter((l) => l.description.trim() !== "");
    if (validLines.length === 0) {
      setError("Please add at least one item with a description.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (isEdit && initialQuotation) {
        // ── EDIT MODE ──────────────────────────────────────────────────────
        const res = await updateQuotationAction({
          quotationId: initialQuotation.id,
          clientId,
          docType,
          clientRfqNumber: fullRfq || undefined,
          documentDate,
          validityDate,
          validityDays,
          vatRate,
          globalDiscountPercent,
          paymentTerms,
          deliveryLeadTime,
          notes,
          defaultCommissionPercent: globalCommission,
          expectedUpdatedAt: initialQuotation.updatedAt,
          items: validLines.map((line) => ({
            itemId: line.itemId,
            brand: line.brand.trim(),
            brandImageUrl: line.brandImageUrl,
            supplierOfferId: line._supplierOfferId ?? null,
            description: line.description,
            unit: line.unit,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent,
            // Preserve original snapshots — do NOT replace from current catalogue
            supplierPriceSnapshot:
              line._supplierPriceSnapshot ?? (line.supplyPrice || null),
            supplierCurrencySnapshot: line._supplierCurrencySnapshot ?? null,
            supplierVatIncludedSnapshot:
              line._supplierVatIncludedSnapshot ?? null,
            supplierVatRateSnapshot: line._supplierVatRateSnapshot ?? null,
            exchangeRateSnapshot: line._exchangeRateSnapshot ?? null,
            baseCostUsdSnapshot:
              line._baseCostUsdSnapshot ?? (line.supplyPrice || null),
            commissionPercent: line.commissionPercent ?? globalCommission,
            commissionAmount:
              line.unitPrice - line.supplyPrice > 0
                ? line.unitPrice - line.supplyPrice
                : 0,
          })),
        });

        if (!res.success) {
          setError(res.error || "Update failed.");
          setIsSubmitting(false);
          scrollToTop();
        } else if (res.quotation) {
          setSavedQuotation({
            id: res.quotation.id,
            reference: res.quotation.internalReference,
            isEdit: true,
          });
          setIsSubmitting(false);
          scrollToTop();
        } else {
          router.push("/dashboard/quotes");
          router.refresh();
        }
      } else {
        // ── CREATE MODE ────────────────────────────────────────────────────
        const res = await createQuotationAction({
          clientId,
          docType,
          internalReference: internalRef.trim(),
          clientRfqNumber: fullRfq || undefined,
          documentDate,
          validityDate,
          validityDays,
          vatRate,
          globalDiscountPercent,
          paymentTerms,
          deliveryLeadTime,
          notes,
          defaultCommissionPercent: globalCommission,
          items: validLines.map((line) => ({
            itemId: line.itemId,
            brand: line.brand.trim(),
            brandImageUrl: line.brandImageUrl,
            description: line.description,
            unit: line.unit,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent,
            supplierPriceSnapshot: line.supplyPrice || null,
            baseCostUsdSnapshot: line.supplyPrice || null,
            commissionAmount:
              line.unitPrice - line.supplyPrice > 0
                ? line.unitPrice - line.supplyPrice
                : 0,
            commissionPercent: line.commissionPercent ?? globalCommission,
          })),
        });

        if (!res.success) {
          setError(res.error || "Creation failed.");
          setIsSubmitting(false);
          scrollToTop();
        } else if (res.quotation) {
          // Show success state with PDF actions before redirecting
          setSavedQuotation({
            id: res.quotation.id,
            reference: res.quotation.internalReference,
            isEdit: false,
          });
          setIsSubmitting(false);
          scrollToTop();
        } else {
          router.push("/dashboard/quotes");
          router.refresh();
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unexpected error");
      setIsSubmitting(false);
      scrollToTop();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!clientId) {
      setError("Please select a client.");
      return;
    }

    if (!isEdit && !internalRef.trim()) {
      setError("The quote reference number (REF N°) is required.");
      return;
    }

    if (isAnyLineUploading) {
      setError("Veuillez attendre la fin du téléversement des images.");
      return;
    }

    if (
      !globalDiscountValid ||
      !Number.isFinite(globalDiscountPercent) ||
      globalDiscountPercent < 0 ||
      globalDiscountPercent > 100
    ) {
      setError("Global discount percentage must be between 0 and 100.");
      return;
    }

    const validLines = lines.filter((l) => l.description.trim() !== "");
    if (validLines.length === 0) {
      setError("Please add at least one item with a description.");
      return;
    }

    if (isEdit && initialQuotation && clientId !== initialQuotation.clientId) {
      setShowClientChangeConfirm(true);
      return;
    }

    await executeSubmit();
  };

  // ── Success State ─────────────────────────────────────────────────────────
  if (savedQuotation) {
    return (
      <div className="*rounded-2xl *border *border-success/30 *bg-success/5 p-8 space-y-6 max-w-lg mx-auto text-center">
        <div className="flex flex-col items-center gap-3">
          <div className="size-14 rounded-full bg-success/15 flex items-center justify-center">
            <CheckCircle2 className="size-7 text-success" />
          </div>
          <div>
            <h2 className="text-lg font-black text-success">
              {savedQuotation.isEdit
                ? "Quote updated successfully!"
                : "Quote saved!"}
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Reference:{" "}
              <span className="font-mono font-bold text-foreground">
                {savedQuotation.reference}
              </span>
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-black text-primary mb-3">
            Generate PDF Document
          </p>
          <QuotationPdfActions
            quotationId={savedQuotation.id}
            quotationRef={savedQuotation.reference}
          />
        </div>

        <button
          type="button"
          onClick={() => {
            router.push("/dashboard/quotes");
            router.refresh();
          }}
          className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-xl border border-border bg-card text-foreground text-xs font-bold hover:bg-secondary transition-colors cursor-pointer"
        >
          <ArrowLeft className="size-4" /> Back to Quotes List
        </button>
      </div>
    );
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Top Bar with back link and submit action */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-border">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-primary transition-colors cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />{" "}
              {backLabel || "Retour à la révision RFQ"}
            </button>
          ) : (
            <Link
              href="/dashboard/quotes"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-primary transition-colors"
            >
              <ArrowLeft className="size-3.5" /> Back to Quotes List
            </Link>
          )}
          {isEdit && initialQuotation && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-semibold">
                Editing Reference:
              </span>
              <span className="font-mono text-xs font-bold bg-primary/10 text-primary px-2.5 py-1 rounded-lg border border-primary/20">
                {initialQuotation.internalReference}
              </span>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-xl bg-destructive/10 p-4 text-xs font-bold text-destructive border border-destructive/20">
            {error}
          </div>
        )}

        {itemCreatedNotice && (
          <div className="rounded-xl bg-success/10 p-4 text-xs font-bold text-success border border-success/20 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="size-4 shrink-0" />
              {itemCreatedNotice}
            </span>
            <button
              type="button"
              onClick={() => setItemCreatedNotice(null)}
              className="p-1 rounded hover:bg-success/15 transition-colors cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {/* Main Grid: Left parameters & lines, Right sticky financial recap */}
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* Left Column (8 cols): Parameters & Lines */}
          <div className="lg:col-span-8 min-w-0 space-y-6">
            {/* Step 1: Parameters */}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-xs space-y-4">
              <h3 className="text-sm font-black text-primary flex items-center gap-2 pb-3 border-b border-border">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold">
                  1
                </span>
                Commercial Parameters &amp; Client
              </h3>

              {/* Client, REF N°, RFQ, Doc Type */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {/* 1. Client */}
                <div>
                  <label className="block text-xs font-bold text-foreground">
                    Recipient Client{" "}
                    {isEdit && !isEligibleForClientEdit ? "(Fixed)" : "*"}
                  </label>
                  <select
                    value={clientId}
                    onChange={(e) => handleClientChange(e.target.value)}
                    disabled={!isEligibleForClientEdit}
                    required
                    className={`h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-bold text-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1 ${
                      !isEligibleForClientEdit
                        ? "opacity-75 cursor-not-allowed bg-secondary/50"
                        : "cursor-pointer"
                    }`}
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. REF N° */}
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-foreground">
                      REF N° (Quote) {isEdit ? "(Auto)" : "*"}
                    </label>
                    {(isFetchingRef || !isEdit) && (
                      <span className="text-[10px] text-muted-foreground font-mono">
                        {isFetchingRef ? "loading…" : "+1 auto"}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    readOnly={isEdit}
                    disabled={isEdit || isFetchingRef}
                    value={internalRef}
                    onChange={(e) => setInternalRef(e.target.value)}
                    placeholder="0088/026/MIS"
                    className={`h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono font-black text-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1 ${
                      isEdit || isFetchingRef
                        ? "opacity-75 cursor-not-allowed bg-secondary/50"
                        : ""
                    }`}
                  />
                </div>

                {/* 3. RFQ Client */}
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-foreground">
                      Client RFQ
                    </label>
                    {fullRfq ? (
                      <span className="text-[10px] font-mono font-black text-primary bg-primary/10 px-1.5 py-0.5 rounded border border-primary/20">
                        {fullRfq}
                      </span>
                    ) : (
                      <span className="text-[10px] text-muted-foreground font-mono">
                        ex: {clientTag}-14425
                      </span>
                    )}
                  </div>
                  <div className="relative mt-1">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-muted-foreground select-none">
                      RFQ-{clientTag}-
                    </span>
                    <input
                      type="text"
                      value={rfqNumber}
                      onChange={(e) => {
                        let val = e.target.value;
                        const prefixRegex = new RegExp(
                          `^RFQ-${clientTag}-`,
                          "i",
                        );
                        val = val
                          .replace(prefixRegex, "")
                          .replace(/\s*OQ$/i, "");
                        setRfqNumber(val);
                      }}
                      placeholder="14425"
                      style={{
                        paddingLeft: `calc(${clientTag.length + 5}ch + 0.9rem)`,
                      }}
                      className="h-9 w-full rounded-xl border border-border bg-card pr-10 text-xs font-mono font-bold text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                    />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-muted-foreground select-none">
                      OQ
                    </span>
                  </div>
                </div>

                {/* 4. Document Type */}
                <div>
                  <label className="block text-xs font-bold text-foreground">
                    Document Type *
                  </label>
                  <select
                    value={docType}
                    onChange={(e) =>
                      setDocType(e.target.value as "QUOTATION" | "PROFORMA")
                    }
                    className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1 cursor-pointer"
                  >
                    <option value="QUOTATION">Standard Quote</option>
                    <option value="PROFORMA">Proforma Invoice</option>
                  </select>
                </div>
              </div>

              {/* Row 2: Document Dates & Validity */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-bold text-foreground">
                    Document Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={documentDate}
                    onChange={(e) => {
                      const nextDocDate = e.target.value;
                      setDocumentDate(nextDocDate);
                      if (nextDocDate) {
                        setValidityDate(
                          addDaysToIsoDate(nextDocDate, Math.max(0, validityDays)),
                        );
                      }
                    }}
                    className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground">
                    Valid Until *
                  </label>
                  <input
                    type="date"
                    required
                    min={documentDate || undefined}
                    value={validityDate}
                    onChange={(e) => {
                      const nextValDate = e.target.value;
                      setValidityDate(nextValDate);
                      if (documentDate && nextValDate) {
                        const diff = diffIsoCalendarDays(
                          documentDate,
                          nextValDate,
                        );
                        if (diff !== null && diff >= 0) {
                          setValidityDays(diff);
                        }
                      }
                    }}
                    className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground">
                    Validity (days)
                  </label>
                  <USNumberInput
                    value={validityDays}
                    onValueChange={(v) => {
                      const days = Math.max(0, Math.round(v ?? 30));
                      setValidityDays(days);
                      if (documentDate) {
                        setValidityDate(addDaysToIsoDate(documentDate, days));
                      }
                    }}
                    decimalScale={0}
                    min={0}
                    required
                    className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                  />
                </div>
              </div>

              {/* Row 3: Terms & Lead times */}
              <div className="grid gap-4 sm:grid-cols-3">

                {/* 2. VAT Rate */}
                <div>
                  <label className="block text-xs font-bold text-foreground">
                    VAT Rate (%)
                  </label>
                  <USNumberInput
                    value={vatRate}
                    onValueChange={(v) => setVatRate(v ?? 0)}
                    decimalScale={2}
                    min={0}
                    max={100}
                    className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                  />
                </div>

                {/* 3. Global Commission */}
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-foreground">
                      Global Commission (%)
                    </label>
                    <span className="text-[10px] text-primary font-bold">
                      default per line
                    </span>
                  </div>
                  <USNumberInput
                    value={globalCommission}
                    onValueChange={(v) => setGlobalCommission(v ?? 0)}
                    decimalScale={2}
                    min={0}
                    max={500}
                    placeholder="ex: 75"
                    className="h-9 w-full rounded-xl border border-primary/30 bg-primary/5 px-3 text-xs font-bold text-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                  />
                </div>
              </div>

              <div>
                <div>
                  <label className="block text-xs font-bold text-foreground">
                    Delivery Lead Time
                  </label>
                  <input
                    type="text"
                    value={deliveryLeadTime}
                    onChange={(e) => setDeliveryLeadTime(e.target.value)}
                    className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                  />
                </div>
              </div>
            </div>

            {/* Step 2: Line Items */}
            <div className="rounded-2xl border border-border bg-card p-3.5 md:p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <h3 className="text-sm font-black text-primary flex items-center gap-2">
                  <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold">
                    2
                  </span>
                  Item &amp; Pricing ({lines.length})
                </h3>
                <button
                  type="button"
                  onClick={addLine}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-secondary/80 text-xs font-bold text-primary hover:bg-primary hover:text-primary-foreground transition-colors cursor-pointer"
                >
                  <Plus className="size-3.5" /> Add{" "}
                  <span className="hidden sm:block">Line</span>
                </button>
              </div>

              <div className="space-y-3.5">
                {lines.map((line, index) => {
                  const qty = Math.max(0, line.quantity || 0);
                  const price = Math.max(0, line.unitPrice || 0);
                  const disc = Math.min(
                    100,
                    Math.max(0, line.discountPercent || 0),
                  );
                  const lineSubtotal = qty * price * (1 - disc / 100);

                  // Effective commission for this line (line-specific or global)
                  const effectiveComm =
                    line.commissionPercent !== null &&
                    line.commissionPercent !== undefined
                      ? line.commissionPercent
                      : globalCommission;
                  const isLineOverride = line.commissionPercent !== null;

                  const uploadState = lineUploads[line._key];
                  const isUploading = uploadState?.uploading ?? false;
                  const uploadError = uploadState?.error ?? null;

                  return (
                    <div
                      key={line._key}
                      className="p-3.5 sm:p-4 rounded-xl border border-border bg-secondary/20 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-muted-foreground">
                        <span className="font-mono text-xs font-black bg-primary text-primary-foreground px-2 py-0.5 rounded-md">
                          Line #{index + 1}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => moveLine(index, "up")}
                              disabled={index === 0}
                              aria-label={`Move Line #${index + 1} up`}
                              title={
                                index === 0
                                  ? "First line cannot move up"
                                  : "Move line up"
                              }
                              className="inline-flex size-7 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-secondary hover:text-primary transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-card disabled:hover:text-foreground"
                            >
                              <ArrowUp className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveLine(index, "down")}
                              disabled={index === lines.length - 1}
                              aria-label={`Move Line #${index + 1} down`}
                              title={
                                index === lines.length - 1
                                  ? "Last line cannot move down"
                                  : "Move line down"
                              }
                              className="inline-flex size-7 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-secondary hover:text-primary transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-card disabled:hover:text-foreground"
                            >
                              <ArrowDown className="size-3.5" />
                            </button>
                          </div>
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeLine(index)}
                              className="text-destructive hover:text-destructive/80 flex items-center gap-1 text-[11px] ml-1 cursor-pointer"
                            >
                              <Trash2 className="size-3.5" /> Remove
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-12">
                        {/* Searchable catalog item combobox */}
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-bold text-foreground">
                            Pre-registered catalog (quick search)
                          </label>
                          <CatalogItemCombobox
                            items={catalogItems}
                            selectedItemId={line.itemId}
                            onSelect={(item) =>
                              handleSelectCatalogItem(index, item)
                            }
                            onCreateNewItem={
                              canCreateCatalogItem
                                ? () =>
                                    setCatalogItemDialog({
                                      mode: "create",
                                      lineKey: line._key,
                                    })
                                : undefined
                            }
                            onEditItem={
                              canCreateCatalogItem
                                ? (item) =>
                                    setCatalogItemDialog({
                                      mode: "edit",
                                      lineKey: line._key,
                                      itemId: item.id,
                                    })
                                : undefined
                            }
                          />
                        </div>

                        {/* Full description */}
                        <div className="sm:col-span-7">
                          <label className="block text-[11px] font-bold text-foreground">
                            Full description for the quote *
                          </label>
                          <input
                            type="text"
                            required
                            value={line.description}
                            onChange={(e) =>
                              updateLine(index, "description", e.target.value)
                            }
                            placeholder="Detailed description of the supply or part..."
                            className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                          />
                        </div>
                      </div>

                      {/* Brand & Optional Visual Section (Column 2: BRAND in PDF) */}
                      <div className="grid gap-3 sm:grid-cols-12 rounded-xl border border-border/80 bg-card/60 p-3">
                        <div className="sm:col-span-5">
                          <div className="flex items-center justify-between gap-2">
                            <label className="block text-[11px] font-bold text-foreground">
                              Brand Name{" "}
                              <span className="text-[10px] font-normal text-muted-foreground">
                                (optional)
                              </span>
                            </label>
                            {line.brand && (
                              <button
                                type="button"
                                onClick={() => updateLine(index, "brand", "")}
                                className="text-[10px] text-muted-foreground hover:text-destructive cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            maxLength={100}
                            value={line.brand}
                            onChange={(e) =>
                              updateLine(index, "brand", e.target.value)
                            }
                            placeholder="Enter brand name (optional)"
                            className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                          />
                        </div>

                        <div className="sm:col-span-7">
                          <label className="block text-[11px] font-bold text-foreground">
                            Brand / Product Image{" "}
                            <span className="text-[10px] font-normal text-muted-foreground">
                              (JPEG/PNG, max 4 MB — optional)
                            </span>
                          </label>

                          <input
                            ref={(el) => {
                              fileInputRefs.current[line._key] = el;
                            }}
                            type="file"
                            accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                            className="sr-only"
                            onChange={(e) => {
                              const selectedFile = e.target.files?.[0] ?? null;
                              e.target.value = "";
                              void handleLineImageUpload(
                                line._key,
                                selectedFile,
                              );
                            }}
                          />

                          <div className="mt-1 flex flex-wrap items-center gap-2.5">
                            {line.brandImageUrl ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="relative flex h-12 w-20 sm:h-14 sm:w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-1">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={line.brandImageUrl}
                                    alt={
                                      line.brand || `Line ${index + 1} brand`
                                    }
                                    className="max-h-full max-w-full object-contain"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isUploading}
                                    onClick={() =>
                                      fileInputRefs.current[line._key]?.click()
                                    }
                                    className="inline-flex items-center gap-1 h-8 px-2 sm:px-2.5 rounded-lg border border-border bg-card text-[11px] font-bold text-foreground hover:bg-secondary transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    {isUploading ? (
                                      <Loader2 className="size-3.5 animate-spin text-primary" />
                                    ) : (
                                      <RefreshCw className="size-3.5 text-primary" />
                                    )}
                                    <span>
                                      {isUploading ? "..." : "Replace"}
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isUploading}
                                    onClick={() =>
                                      handleRemoveLineImage(line._key)
                                    }
                                    className="inline-flex items-center gap-1 h-8 px-2 sm:px-2.5 rounded-lg border border-destructive/30 bg-destructive/5 text-[11px] font-bold text-destructive hover:bg-destructive/10 transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <Trash2 className="size-3.5" />
                                    <span>Remove</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isUploading}
                                onClick={() =>
                                  fileInputRefs.current[line._key]?.click()
                                }
                                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-dashed border-primary/40 bg-primary/5 text-xs font-bold text-primary hover:bg-primary/10 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {isUploading ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <ImagePlus className="size-3.5" />
                                )}
                                {isUploading
                                  ? "Uploading image..."
                                  : "Upload Image"}
                              </button>
                            )}
                          </div>

                          {uploadError && (
                            <p className="mt-1.5 text-[11px] font-semibold text-destructive">
                              {uploadError}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Row: Unit | Qty | Purchase Cost | Commission % | Sale Price | Total */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-foreground">
                            Unit *
                          </label>
                          <input
                            type="text"
                            required
                            value={line.unit}
                            onChange={(e) =>
                              updateLine(index, "unit", e.target.value)
                            }
                            placeholder="Pce, Metre, Lot..."
                            className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-foreground">
                            Quantity *
                          </label>
                          <USNumberInput
                            value={line.quantity}
                            onValueChange={(val) =>
                              updateLine(index, "quantity", val ?? 0)
                            }
                            decimalScale={4}
                            minDecimalsDisplay={0}
                            min={0.0001}
                            allowZero={false}
                            required
                            className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono font-bold text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-1">
                          <label className="block text-[11px] font-bold text-muted-foreground">
                            Purchase Cost ($){" "}
                            <span className="text-[9px] font-normal">
                              (Supplier)
                            </span>
                          </label>
                          <USNumberInput
                            value={line.supplyPrice}
                            onValueChange={(val) => {
                              const newBuy = val ?? 0;
                              const newSell =
                                newBuy > 0
                                  ? newBuy * (1 + effectiveComm / 100)
                                  : line.unitPrice;
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i !== index
                                    ? l
                                    : {
                                        ...l,
                                        supplyPrice: newBuy,
                                        unitPrice:
                                          newBuy > 0 ? newSell : l.unitPrice,
                                      },
                                ),
                              );
                            }}
                            decimalScale={4}
                            minDecimalsDisplay={2}
                            min={0}
                            placeholder="0.00"
                            className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                          />
                        </div>

                        {/* Second row of 3 */}
                        <div>
                          <div className="flex items-center justify-between">
                            <label className="block text-[11px] font-bold text-foreground">
                              Commission (%)
                            </label>
                            {isLineOverride ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const buy = line.supplyPrice;
                                  const newSell =
                                    buy > 0
                                      ? buy * (1 + globalCommission / 100)
                                      : line.unitPrice;
                                  setLines((prev) =>
                                    prev.map((l, i) =>
                                      i !== index
                                        ? l
                                        : {
                                            ...l,
                                            commissionPercent: null,
                                            unitPrice:
                                              buy > 0 ? newSell : l.unitPrice,
                                          },
                                    ),
                                  );
                                }}
                                className="text-[9px] text-primary underline cursor-pointer hover:text-primary/70"
                                title="Reset to global commission"
                              >
                                ↺ global
                              </button>
                            ) : (
                              <span className="text-[9px] text-muted-foreground font-mono">
                                = {globalCommission}%
                              </span>
                            )}
                          </div>
                          <USNumberInput
                            value={line.commissionPercent}
                            placeholder={String(globalCommission)}
                            onValueChange={(val) => {
                              const buy = line.supplyPrice;
                              const comm =
                                val !== null ? val : globalCommission;
                              const newSell =
                                buy > 0
                                  ? buy * (1 + comm / 100)
                                  : line.unitPrice;
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i !== index
                                    ? l
                                    : {
                                        ...l,
                                        commissionPercent: val,
                                        unitPrice:
                                          buy > 0 ? newSell : l.unitPrice,
                                      },
                                ),
                              );
                            }}
                            decimalScale={2}
                            minDecimalsDisplay={0}
                            min={0}
                            max={500}
                            className={`h-9 w-full rounded-xl border px-3 text-xs font-mono font-bold focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1 ${
                              isLineOverride
                                ? "border-amber-400/60 bg-amber-50 text-amber-700 dark:bg-amber-950/20 dark:text-amber-400"
                                : "border-border bg-card text-foreground"
                            }`}
                          />
                        </div>

                        <div>
                          <label className="flex w-full items-baseline justify-between gap-2 text-[11px] font-bold text-foreground">
                            <span>Sale Price excl. tax ($) *</span>
                            <span className="hidden md:inline text-[9px] font-normal text-primary">
                              (Client)
                            </span>
                          </label>
                          <USNumberInput
                            value={line.unitPrice}
                            onValueChange={(val) =>
                              updateLine(index, "unitPrice", val ?? 0)
                            }
                            decimalScale={4}
                            minDecimalsDisplay={2}
                            min={0}
                            required
                            className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono font-bold text-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-1">
                          <label className="block text-[11px] font-bold text-foreground">
                            Line Total excl. tax
                          </label>
                          <div className="h-9 w-full rounded-xl border border-border bg-secondary/50 px-3 flex items-center font-mono font-black text-primary text-xs mt-1">
                            {formatUSD(lineSubtotal)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column (4 cols): Sticky Financial Recap */}
          <div className="lg:col-span-4 min-w-0 lg:sticky lg:top-0 self-start">
            <div className="rounded-2xl border border-border bg-card p-6 shadow-xs space-y-5 max-h-[calc(100dvh-5rem)] overflow-y-auto">
              <h3 className="text-sm font-black text-primary flex items-center gap-2 pb-3 border-b border-border">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold">
                  3
                </span>
                Financial Summary
              </h3>

              {/* Purchase cost & Commission preview */}
              <div className="rounded-xl bg-secondary/40 border border-border p-3.5 space-y-2">
                {/* Global commission indicator */}
                <div className="flex justify-between items-center text-xs pb-2 border-b border-border/60">
                  <span className="font-bold text-foreground">
                    Global commission:
                  </span>
                  <span className="font-mono font-black text-primary bg-primary/10 px-2 py-0.5 rounded">
                    {globalCommission}%
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-muted-foreground">
                    Total purchase cost:
                  </span>
                  <span className="font-mono font-bold text-foreground">
                    {formatUSD(totalPurchaseCost)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-muted-foreground">
                    Margin / Commission:
                  </span>
                  <span
                    className={`font-mono font-bold ${
                      grossMargin >= 0 ? "text-success" : "text-destructive"
                    }`}
                  >
                    {formatUSD(grossMargin)}{" "}
                    {totalPurchaseCost > 0
                      ? `(${marginPercent >= 0 ? "+" : ""}${marginPercent.toFixed(1)}%)`
                      : ""}
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground pt-1.5 border-t border-border/60">
                  Total without commission (purchase cost):{" "}
                  <span className="font-bold text-foreground">
                    {formatUSD(totalPurchaseCost)}
                  </span>
                </p>
              </div>

              {/* Client-facing totals */}
              <div className="space-y-3 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Gross Subtotal excl. VAT:</span>
                  <span className="font-mono font-bold text-foreground">
                    {formatUSD(financials.grossSubtotal)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label className="text-muted-foreground font-semibold shrink-0">
                    Global Discount (%):
                  </label>
                  <div className="w-24">
                    <USNumberInput
                      value={globalDiscountPercent}
                      onValueChange={(val) =>
                        setGlobalDiscountPercent(val ?? 0)
                      }
                      onValidityChange={(v) => setGlobalDiscountValid(v)}
                      decimalScale={2}
                      minDecimalsDisplay={0}
                      min={0}
                      max={100}
                      placeholder="0"
                      className="h-8 w-full rounded-lg border border-border bg-card px-2.5 text-right text-xs font-mono font-bold text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                </div>

                {(globalDiscountPercent > 0 || globalDiscountAmount > 0) && (
                  <>
                    <div className="flex justify-between text-destructive font-semibold">
                      <span>Discount Amount ({globalDiscountPercent}%):</span>
                      <span className="font-mono font-bold">
                        -{formatUSD(globalDiscountAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between text-foreground font-semibold pt-1.5 border-t border-border/60">
                      <span>Net Subtotal excl. VAT:</span>
                      <span className="font-mono font-bold">
                        {formatUSD(netSubtotal)}
                      </span>
                    </div>
                  </>
                )}

                <div className="flex justify-between text-muted-foreground">
                  <span>VAT Rate:</span>
                  <span className="font-mono font-bold text-foreground">
                    {vatRate}%
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>VAT Amount:</span>
                  <span className="font-mono font-bold text-foreground">
                    {formatUSD(vatAmount)}
                  </span>
                </div>
                <div className="pt-3 border-t border-border flex justify-between items-baseline">
                  <div>
                    <span className="text-xs font-black uppercase text-foreground">
                      GRAND TOTAL TTC
                    </span>
                    <p className="text-[10px] text-muted-foreground">
                      Official currency: USD
                    </p>
                  </div>
                  <span className="font-mono text-2xl font-black text-primary">
                    {formatUSD(grandTotal)}
                  </span>
                </div>
              </div>

              {error && (
                <p className="text-xs font-bold text-destructive bg-destructive/10 p-2.5 rounded-xl border border-destructive/20">
                  {error}
                </p>
              )}

              <div className="pt-3 border-t border-border">
                {isAnyLineUploading && (
                  <p className="mb-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    Image upload in progress... Please wait before saving.
                  </p>
                )}
                <button
                  type="submit"
                  disabled={isSubmitting || isAnyLineUploading}
                  className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-success text-success-foreground text-xs font-bold hover:bg-success/90 transition-colors shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="size-4" />
                  {isAnyLineUploading
                    ? "Uploading image..."
                    : isSubmitting
                      ? isEdit
                        ? "Saving changes..."
                        : "Generating..."
                      : isEdit
                        ? "Save Changes"
                        : "Validate & Generate"}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile Sticky Quick Summary & Submit */}
        <div className="lg:hidden sticky bottom-2 rounded-2xl border border-border bg-card/95 backdrop-blur-md p-3.5 z-20 flex items-center justify-between gap-3 shadow-lg">
          <div>
            <span className="text-[10px] text-muted-foreground uppercase font-bold block leading-none">
              Total incl. tax
            </span>
            <span className="font-mono text-base font-black text-primary leading-tight">
              {formatUSD(grandTotal)}
            </span>
          </div>
          <button
            type="submit"
            disabled={isSubmitting || isAnyLineUploading}
            className="h-10 px-5 rounded-xl bg-success text-success-foreground text-xs font-bold hover:bg-success/90 transition-colors shadow-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="size-4" />
            {isAnyLineUploading
              ? "Uploading..."
              : isSubmitting
                ? isEdit
                  ? "Saving..."
                  : "Generating..."
                : isEdit
                  ? "Save Changes"
                  : "Validate & Generate"}
          </button>
        </div>
      </form>

      {canCreateCatalogItem && (
        <NewItemDialog
          open={catalogItemDialog !== null}
          mode={catalogItemDialog?.mode ?? "create"}
          itemId={
            catalogItemDialog?.mode === "edit"
              ? catalogItemDialog.itemId
              : null
          }
          initialDraft={(() => {
            if (catalogItemDialog?.mode !== "create") return null;
            const targetLine = lines.find(
              (l) => l._key === catalogItemDialog.lineKey,
            );
            if (!targetLine) return null;
            const rawDesc = targetLine.description.trim();
            const sepIdx = rawDesc.indexOf(" — ");
            return {
              designation:
                sepIdx > 0 ? rawDesc.slice(0, sepIdx).trim() : undefined,
              description:
                sepIdx > 0 ? rawDesc.slice(sepIdx + 3).trim() : rawDesc,
              unitCode: targetLine.unit || undefined,
              brandName: targetLine.brand.trim() || undefined,
            };
          })()}
          onClose={() => setCatalogItemDialog(null)}
          categories={categories}
          brands={brands}
          units={units}
          suppliers={suppliers}
          clients={clients}
          defaultClientId={clientId}
          onSaved={handleCatalogItemSaved}
        />
      )}

      <ResponsiveModal
        open={showClientChangeConfirm}
        onClose={() => {
          if (!isSubmitting) setShowClientChangeConfirm(false);
        }}
        title="Change Recipient Client?"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Changing the recipient will assign a new quotation reference to the
            selected client. Existing quotation items and commercial parameters
            will be preserved.
          </p>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setShowClientChangeConfirm(false)}
              className="h-9 px-4 rounded-xl border border-border bg-card text-foreground text-xs font-bold hover:bg-secondary transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setShowClientChangeConfirm(false);
                void executeSubmit();
              }}
              className="h-9 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition-colors shadow-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              Confirm Change
            </button>
          </div>
        </div>
      </ResponsiveModal>
    </>
  );
}
