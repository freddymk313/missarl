"use client";

import { useRef, useState, useTransition } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import type {
  BrandRecord,
  CategoryRecord,
  ItemRecord,
  UnitRecord,
} from "@/lib/db/items";
import type { ClientRecord } from "@/lib/db/clients";
import type { SupplierRecord } from "@/lib/db/suppliers";
import {
  createItemAction,
  syncItemClientCodesAction,
  updateItemAction,
} from "@/actions/items";
import { validateOptionalCatalogPrice } from "@/lib/rfq-import-types";
import { USNumberInput } from "@/components/dashboard/ui/us-number-input";

interface ClientCodeRow {
  id?: string;
  clientId: string;
  value: string;
}

function extractClientCodeRows(item?: ItemRecord | null): ClientCodeRow[] {
  return (item?.identifiers ?? [])
    .filter((ident) => ident.kind === "CLIENT_CODE")
    .map((ident) => ({
      id: ident.id,
      clientId: ident.clientId ?? "",
      value: ident.value,
    }));
}

function SpecsEditor({
  value,
  onChange,
}: {
  value: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
}) {
  const entries = Object.entries(value);
  const add = () => onChange({ ...value, "": "" });
  const remove = (key: string) => {
    const next = { ...value };
    delete next[key];
    onChange(next);
  };
  const updateKey = (oldKey: string, newKey: string) => {
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(value)) {
      next[k === oldKey ? newKey : k] = v;
    }
    onChange(next);
  };
  const updateVal = (key: string, val: string) =>
    onChange({ ...value, [key]: val });

  return (
    <div className="space-y-2">
      {entries.map(([k, v], i) => (
        <div key={i} className="flex gap-2 items-center">
          <input
            placeholder="Key (e.g. Power)"
            value={k}
            onChange={(e) => updateKey(k, e.target.value)}
            className="h-9 flex-1 rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
          />
          <input
            placeholder="Value (e.g. 132 kW)"
            value={v}
            onChange={(e) => updateVal(k, e.target.value)}
            className="h-9 flex-1 rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="button"
            onClick={() => remove(k)}
            className="p-1 rounded text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="text-xs text-primary hover:underline font-semibold cursor-pointer"
      >
        + Add specification
      </button>
    </div>
  );
}

function ClientCodesEditor({
  value,
  onChange,
  clients,
  defaultClientId,
}: {
  value: ClientCodeRow[];
  onChange: (v: ClientCodeRow[]) => void;
  clients: ClientRecord[];
  defaultClientId?: string;
}) {
  const fallbackClientId =
    (defaultClientId && clients.some((c) => c.id === defaultClientId)
      ? defaultClientId
      : clients[0]?.id) ?? "";

  const add = () =>
    onChange([...value, { clientId: fallbackClientId, value: "" }]);
  const remove = (i: number) => onChange(value.filter((_, j) => j !== i));
  const update = (i: number, field: keyof ClientCodeRow, val: string) =>
    onChange(value.map((row, j) => (j === i ? { ...row, [field]: val } : row)));

  return (
    <div className="space-y-2">
      {value.map((row, i) => (
        <div key={i} className="flex gap-2 items-center">
          <select
            value={row.clientId}
            onChange={(e) => update(i, "clientId", e.target.value)}
            className="h-9 w-40 rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
          >
            <option value="">Select client…</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </select>
          <input
            placeholder="Client code (e.g. KI78967)"
            value={row.value}
            onChange={(e) => update(i, "value", e.target.value)}
            className="h-9 flex-1 rounded-xl border border-border bg-card px-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="button"
            onClick={() => remove(i)}
            className="p-1 rounded text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      {clients.length > 0 && (
        <button
          type="button"
          onClick={add}
          className="text-xs text-primary hover:underline font-semibold cursor-pointer"
        >
          + Add client code
        </button>
      )}
    </div>
  );
}

export interface CatalogItemDraftPrefill {
  designation?: string;
  description?: string;
  unitCode?: string;
  brandName?: string;
}

export interface CatalogItemFormProps {
  mode: "create" | "edit";
  initialItem?: ItemRecord | null;
  initialDraft?: CatalogItemDraftPrefill | null;
  categories: CategoryRecord[];
  brands: BrandRecord[];
  units: UnitRecord[];
  suppliers: SupplierRecord[];
  clients: ClientRecord[];
  defaultClientId?: string;
  onCancel: () => void;
  onSaved: (item: ItemRecord, mode: "create" | "edit") => void;
}

export function CatalogItemForm({
  mode,
  initialItem,
  initialDraft,
  categories,
  brands,
  units,
  suppliers,
  clients,
  defaultClientId,
  onCancel,
  onSaved,
}: CatalogItemFormProps) {
  const isEdit = mode === "edit" && !!initialItem;

  const initialSupply = isEdit
    ? initialItem.supplyPrice != null
      ? initialItem.supplyPrice
      : initialItem.cheapestOfferUsd != null
        ? initialItem.cheapestOfferUsd
        : null
    : null;

  const [designation, setDesignation] = useState(
    isEdit ? (initialItem.designation ?? "") : (initialDraft?.designation ?? ""),
  );
  const [description, setDescription] = useState(
    isEdit ? initialItem.description : (initialDraft?.description ?? ""),
  );
  const [categoryId, setCategoryId] = useState(
    isEdit ? (initialItem.categoryId ?? "") : "",
  );
  const [brandName, setBrandName] = useState(
    isEdit ? (initialItem.brandName ?? "") : (initialDraft?.brandName ?? ""),
  );
  const [mpn, setMpn] = useState(
    isEdit ? (initialItem.manufacturerPartNumber ?? "") : "",
  );
  const [unitCode, setUnitCode] = useState(
    isEdit
      ? (initialItem.unitCode ?? "EA")
      : initialDraft?.unitCode &&
          units.some((u) => u.code === initialDraft.unitCode)
        ? initialDraft.unitCode
        : (units[0]?.code ?? "EA"),
  );
  const [supplyPrice, setSupplyPrice] = useState<number | null>(initialSupply);
  const [quotedPrice, setQuotedPrice] = useState<number | null>(
    isEdit ? (initialItem.quotedPrice ?? null) : null,
  );
  const [supplyPriceValid, setSupplyPriceValid] = useState(true);
  const [quotedPriceValid, setQuotedPriceValid] = useState(true);
  const [specs, setSpecs] = useState<Record<string, string>>(
    isEdit ? (initialItem.specs ?? {}) : {},
  );
  const [clientCodes, setClientCodes] = useState<ClientCodeRow[]>(() =>
    isEdit ? extractClientCodeRows(initialItem) : [],
  );
  const [clientCodesTouched, setClientCodesTouched] = useState(false);

  // Product Image state
  const [catalogImageUrl, setCatalogImageUrl] = useState<string | null>(
    isEdit ? (initialItem.catalogImageUrl ?? null) : null,
  );
  const [catalogImageTouched, setCatalogImageTouched] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState("");
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);

  // Optional initial supplier offer (create only)
  const [includeOffer, setIncludeOffer] = useState(false);
  const [offerSupplierId, setOfferSupplierId] = useState(suppliers[0]?.id ?? "");
  const [offerSupplierCode, setOfferSupplierCode] = useState("");
  const [offerPrice, setOfferPrice] = useState<number | null>(null);
  const [offerLeadTime, setOfferLeadTime] = useState<number | null>(null);
  const [offerMinQty, setOfferMinQty] = useState<number | null>(null);
  const [offerPriceValid, setOfferPriceValid] = useState(true);
  const [offerLeadTimeValid, setOfferLeadTimeValid] = useState(true);
  const [offerMinQtyValid, setOfferMinQtyValid] = useState(true);
  const [offerDate, setOfferDate] = useState(
    new Date().toISOString().split("T")[0],
  );
  const [offerValidUntil, setOfferValidUntil] = useState("");
  const [offerNotes, setOfferNotes] = useState("");

  const [formError, setFormError] = useState("");
  const [isSubmitting, startSubmit] = useTransition();
  const [prevInitialItem, setPrevInitialItem] = useState(initialItem);

  // Sync async hydrated item details when editing in ArticlesManager
  if (isEdit && initialItem && initialItem !== prevInitialItem) {
    setPrevInitialItem(initialItem);
    if (initialItem.supplyPrice != null) {
      setSupplyPrice(initialItem.supplyPrice);
    } else if (initialItem.cheapestOfferUsd != null && supplyPrice === null) {
      setSupplyPrice(initialItem.cheapestOfferUsd);
    }
    if (initialItem.quotedPrice != null) {
      setQuotedPrice(initialItem.quotedPrice);
    }
    if (initialItem.specs && Object.keys(initialItem.specs).length > 0) {
      setSpecs(initialItem.specs);
    }
    if (!catalogImageTouched && initialItem.catalogImageUrl !== undefined) {
      setCatalogImageUrl(initialItem.catalogImageUrl ?? null);
    }
    if (!clientCodesTouched && initialItem.identifiers !== undefined) {
      setClientCodes(extractClientCodeRows(initialItem));
    }
  }

  const handleCatalogImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImageUploadError("");

    if (!["image/jpeg", "image/png"].includes(file.type)) {
      setImageUploadError("Only JPEG and PNG images are supported.");
      if (imageFileInputRef.current) {
        imageFileInputRef.current.value = "";
      }
      return;
    }

    if (file.size > 4 * 1024 * 1024) {
      setImageUploadError("Image size must not exceed 4 MB.");
      if (imageFileInputRef.current) {
        imageFileInputRef.current.value = "";
      }
      return;
    }

    setIsUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/items/catalog-image", {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json().catch(() => null)) as
        | { url?: string; error?: string }
        | null;

      if (!response.ok || !payload?.url) {
        setImageUploadError(
          payload?.error || "Failed to upload product image.",
        );
        return;
      }

      setCatalogImageUrl(payload.url);
      setCatalogImageTouched(true);
    } catch {
      setImageUploadError("Network error while uploading product image.");
    } finally {
      setIsUploadingImage(false);
      if (imageFileInputRef.current) {
        imageFileInputRef.current.value = "";
      }
    }
  };

  const handleRemoveCatalogImage = () => {
    setCatalogImageUrl(null);
    setCatalogImageTouched(true);
    setImageUploadError("");
    if (imageFileInputRef.current) {
      imageFileInputRef.current.value = "";
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (isUploadingImage) {
      setFormError("Please wait for the product image upload to finish.");
      return;
    }

    if (!supplyPriceValid || !quotedPriceValid) {
      setFormError("Please fix invalid numeric inputs before saving.");
      return;
    }

    if (
      !isEdit &&
      includeOffer &&
      (!offerPriceValid || !offerLeadTimeValid || !offerMinQtyValid)
    ) {
      setFormError("Please fix invalid supplier offer numeric inputs.");
      return;
    }

    const supplyCheck = validateOptionalCatalogPrice(
      supplyPrice,
      "Supply Price ($)",
    );
    if (!supplyCheck.ok) {
      setFormError(supplyCheck.error);
      return;
    }

    const quotedCheck = validateOptionalCatalogPrice(
      quotedPrice,
      "Quoted Price ($)",
    );
    if (!quotedCheck.ok) {
      setFormError(quotedCheck.error);
      return;
    }

    const hasMissingClient = clientCodes.some(
      (cc) => cc.value.trim() !== "" && !cc.clientId,
    );
    if (hasMissingClient) {
      setFormError("Please select a client for every client code.");
      return;
    }

    const cleanClientCodes = clientCodes
      .filter((cc) => cc.clientId && cc.value.trim() !== "")
      .map((cc) => ({
        id: cc.id,
        clientId: cc.clientId,
        value: cc.value.trim(),
      }));

    startSubmit(async () => {
      if (isEdit && initialItem) {
        const res = await updateItemAction(initialItem.id, {
          designation,
          description,
          categoryId: categoryId || null,
          brandName: brandName || null,
          manufacturerPartNumber: mpn || null,
          unitCode: unitCode || null,
          supplyPrice: supplyCheck.value,
          quotedPrice: quotedCheck.value,
          specs,
          catalogImageUrl: catalogImageTouched ? catalogImageUrl : undefined,
        });
        if (!res.success) {
          setFormError(res.error || "Update failed.");
          return;
        }

        let finalItem = res.item;
        if (clientCodesTouched) {
          const syncRes = await syncItemClientCodesAction(
            initialItem.id,
            cleanClientCodes,
          );
          if (!syncRes.success) {
            setFormError(syncRes.error || "Failed to update client codes.");
            return;
          }
          if (syncRes.item) {
            finalItem = syncRes.item;
          }
        }

        if (finalItem) {
          onSaved(finalItem, "edit");
        }
      } else {
        const offerSupplyFallback =
          supplyCheck.value === null && offerPrice !== null
            ? validateOptionalCatalogPrice(offerPrice, "Supplier Price ($)")
            : null;
        if (offerSupplyFallback && !offerSupplyFallback.ok) {
          setFormError(offerSupplyFallback.error);
          return;
        }
        const effectiveSupplyPrice =
          supplyCheck.value !== null
            ? supplyCheck.value
            : offerSupplyFallback && offerSupplyFallback.ok
              ? offerSupplyFallback.value
              : null;

        const res = await createItemAction({
          designation,
          description,
          categoryId: categoryId || undefined,
          brandName: brandName || undefined,
          manufacturerPartNumber: mpn || undefined,
          unitCode,
          supplyPrice: effectiveSupplyPrice,
          quotedPrice: quotedCheck.value,
          specs,
          catalogImageUrl: catalogImageUrl ?? undefined,
          clientCodes:
            cleanClientCodes.length > 0 ? cleanClientCodes : undefined,
          offer:
            includeOffer && offerSupplierId && offerPrice !== null
              ? {
                  supplierId: offerSupplierId,
                  supplierItemCode: offerSupplierCode || undefined,
                  currencyCode: "USD",
                  currency: "USD",
                  unitPrice: offerPrice,
                  leadTimeDays: offerLeadTime ?? undefined,
                  minOrderQty: offerMinQty ?? undefined,
                  quotedOn: offerDate || undefined,
                  validUntil: offerValidUntil || undefined,
                  notes: offerNotes || undefined,
                }
              : undefined,
        });

        if (!res.success) {
          setFormError(res.error || "Creation failed.");
        } else if (res.item) {
          onSaved(res.item, "create");
        }
      }
    });
  };

  return (
    <>
      {formError && (
        <div className="mb-4 rounded-xl bg-destructive/10 p-3 text-xs font-semibold text-destructive border border-destructive/20">
          {formError}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Section: Identification */}
        <fieldset>
          <legend className="text-xs font-black text-primary uppercase tracking-wide mb-3">
            Identification
          </legend>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-foreground">
                Short Designation *{" "}
                <span className="text-muted-foreground font-normal">
                  (noun first, e.g. MOTOR, ELECTRIC 132KW)
                </span>
              </label>
              <input
                required
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="VALVE, BUTTERFLY PN16 DN100"
                className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-foreground">
                Full Technical Description *
              </label>
              <textarea
                required
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detailed technical specification…"
                className="w-full rounded-xl border border-border bg-card p-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-foreground">
                  Category *
                </label>
                <select
                  required
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                >
                  <option value="">Select…</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameFr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-foreground">
                  Unit *
                </label>
                <select
                  required
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                  className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                >
                  {units.map((u) => (
                    <option key={u.code} value={u.code}>
                      {u.code} — {u.labelFr}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-foreground">
                  Brand / Manufacturer
                </label>
                <input
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  list="brands-catalog-list"
                  placeholder="KSB, Schneider, Weir…"
                  className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                />
                <datalist id="brands-catalog-list">
                  {brands.map((b) => (
                    <option key={b.id} value={b.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-bold text-foreground">
                  Manufacturer Part Number (MPN)
                </label>
                <input
                  value={mpn}
                  onChange={(e) => setMpn(e.target.value)}
                  placeholder="SDW6205050AENORV"
                  className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                />
              </div>
            </div>

            {/* Product Image */}
            <div className="rounded-xl border border-border bg-secondary/20 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label className="block text-xs font-bold text-foreground">
                    Product Image
                  </label>
                  <p className="text-[11px] text-muted-foreground">
                    JPEG or PNG, max 4 MB. Automatically reused on quotation lines.
                  </p>
                </div>
                <input
                  ref={imageFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                  onChange={handleCatalogImageUpload}
                  className="hidden"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isUploadingImage}
                    onClick={() => imageFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary disabled:opacity-60 cursor-pointer"
                  >
                    {isUploadingImage ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" />
                    )}
                    {isUploadingImage
                      ? "Uploading..."
                      : catalogImageUrl
                        ? "Replace"
                        : "Upload Image"}
                  </button>
                  {catalogImageUrl && (
                    <button
                      type="button"
                      disabled={isUploadingImage}
                      onClick={handleRemoveCatalogImage}
                      className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-60 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  )}
                </div>
              </div>
              {catalogImageUrl && (
                <div className="rounded-lg border border-border bg-white p-2 flex items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={catalogImageUrl}
                    alt={designation || "Catalogue product preview"}
                    className="max-h-36 w-auto object-contain"
                  />
                </div>
              )}
              {imageUploadError && (
                <p className="text-xs font-medium text-destructive flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  {imageUploadError}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-foreground">
                  Supply Price ($){" "}
                  <span className="text-muted-foreground font-normal">
                    (Coût fournisseur)
                  </span>
                </label>
                <USNumberInput
                  value={supplyPrice}
                  onValueChange={setSupplyPrice}
                  onValidityChange={(v) => setSupplyPriceValid(v)}
                  decimalScale={4}
                  minDecimalsDisplay={2}
                  min={0}
                  placeholder="0.00"
                  className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-foreground">
                  Quoted Price ($){" "}
                  <span className="text-muted-foreground font-normal">
                    (Prix devisé client)
                  </span>
                </label>
                <USNumberInput
                  value={quotedPrice}
                  onValueChange={setQuotedPrice}
                  onValidityChange={(v) => setQuotedPriceValid(v)}
                  decimalScale={4}
                  minDecimalsDisplay={2}
                  min={0}
                  placeholder="0.00"
                  className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono font-bold text-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                />
              </div>
            </div>
          </div>
        </fieldset>

        {/* Section: Specs */}
        <fieldset>
          <legend className="text-xs font-black text-primary uppercase tracking-wide mb-3">
            Specifications{" "}
            <span className="text-muted-foreground font-normal normal-case">
              (optional key/value)
            </span>
          </legend>
          <SpecsEditor value={specs} onChange={setSpecs} />
        </fieldset>

        {/* Section: Client Codes */}
        <fieldset>
          <legend className="text-xs font-black text-primary uppercase tracking-wide mb-3">
            Client Codes{" "}
            <span className="text-muted-foreground font-normal normal-case">
              (optional)
            </span>
          </legend>
          <ClientCodesEditor
            value={clientCodes}
            onChange={(next) => {
              setClientCodes(next);
              setClientCodesTouched(true);
            }}
            clients={clients}
            defaultClientId={defaultClientId}
          />
        </fieldset>

        {/* Section: Supplier Offer (create only) */}
        {!isEdit && suppliers.length > 0 && (
          <fieldset>
            <legend className="text-xs font-black text-primary uppercase tracking-wide mb-2 flex items-center gap-2">
              Supplier Offer
              <button
                type="button"
                onClick={() => setIncludeOffer(!includeOffer)}
                className="text-[10px] font-normal text-primary hover:underline normal-case cursor-pointer"
              >
                {includeOffer ? (
                  <>
                    <ChevronUp className="inline size-3 mr-0.5" /> Hide
                  </>
                ) : (
                  <>
                    <ChevronDown className="inline size-3 mr-0.5" /> Add one
                  </>
                )}
              </button>
            </legend>
            {includeOffer && (
              <div className="space-y-3 rounded-xl border border-border bg-secondary/20 p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-foreground">
                      Supplier *
                    </label>
                    <select
                      value={offerSupplierId}
                      onChange={(e) => setOfferSupplierId(e.target.value)}
                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                    >
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-foreground">
                      Supplier Item Code
                    </label>
                    <input
                      value={offerSupplierCode}
                      onChange={(e) => setOfferSupplierCode(e.target.value)}
                      placeholder="Supplier's own reference"
                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-foreground">
                      Currency
                    </label>
                    <div className="h-9 flex items-center px-3 rounded-xl border border-border bg-card text-xs font-mono font-bold text-foreground mt-1">
                      USD ($)
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-foreground">
                      Supplier Price ($) *
                    </label>
                    <div className="relative mt-1">
                      <span className="absolute left-3 top-4.5 -translate-y-1/2 text-xs text-muted-foreground font-bold pointer-events-none">
                        $
                      </span>
                      <USNumberInput
                        value={offerPrice}
                        onValueChange={setOfferPrice}
                        onValidityChange={(v) => setOfferPriceValid(v)}
                        decimalScale={4}
                        minDecimalsDisplay={2}
                        min={0}
                        placeholder="0.00"
                        className="h-9 w-full rounded-xl border border-border bg-card pl-7 pr-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-foreground">
                      Quoted On
                    </label>
                    <input
                      type="date"
                      value={offerDate}
                      onChange={(e) => setOfferDate(e.target.value)}
                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-foreground">
                      Valid Until
                    </label>
                    <input
                      type="date"
                      value={offerValidUntil}
                      onChange={(e) => setOfferValidUntil(e.target.value)}
                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-foreground">
                      Lead Time (days)
                    </label>
                    <USNumberInput
                      value={offerLeadTime}
                      onValueChange={setOfferLeadTime}
                      onValidityChange={(v) => setOfferLeadTimeValid(v)}
                      decimalScale={0}
                      minDecimalsDisplay={0}
                      min={0}
                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-foreground">
                      Min. Order Qty
                    </label>
                    <USNumberInput
                      value={offerMinQty}
                      onValueChange={setOfferMinQty}
                      onValidityChange={(v) => setOfferMinQtyValid(v)}
                      decimalScale={3}
                      minDecimalsDisplay={0}
                      min={0}
                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground">
                    Notes
                  </label>
                  <input
                    value={offerNotes}
                    onChange={(e) => setOfferNotes(e.target.value)}
                    placeholder="e.g. FOB Johannesburg, subject to availability"
                    className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 mt-1"
                  />
                </div>
              </div>
            )}
          </fieldset>
        )}

        <div className="flex justify-end gap-3 pt-3 border-t border-border">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-4 rounded-xl border border-border bg-card text-foreground text-xs font-bold hover:bg-secondary transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="h-9 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition-colors shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-2"
          >
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {isEdit ? "Save Changes" : "Create Item"}
          </button>
        </div>
      </form>
    </>
  );
}
