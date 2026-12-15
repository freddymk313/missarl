"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import type {
  BrandRecord,
  CategoryRecord,
  ItemRecord,
  UnitRecord,
} from "@/lib/db/items";
import type { ClientRecord } from "@/lib/db/clients";
import type { SupplierRecord } from "@/lib/db/suppliers";
import { getItemAction } from "@/actions/items";
import {
  CatalogItemForm,
  type CatalogItemDraftPrefill,
} from "@/components/dashboard/catalog-item-form";
import { ResponsiveModal } from "@/components/dashboard/ui/responsive-modal";

export interface NewItemDialogProps {
  open: boolean;
  mode?: "create" | "edit";
  itemId?: string | null;
  initialDraft?: CatalogItemDraftPrefill | null;
  onClose: () => void;
  categories: CategoryRecord[];
  brands: BrandRecord[];
  units: UnitRecord[];
  suppliers: SupplierRecord[];
  clients: ClientRecord[];
  defaultClientId?: string;
  onCreated?: (item: ItemRecord) => void;
  onSaved?: (item: ItemRecord, mode: "create" | "edit") => void;
}

function EditCatalogItemLoader({
  itemId,
  categories,
  brands,
  units,
  suppliers,
  clients,
  defaultClientId,
  onClose,
  onSaved,
}: {
  itemId: string;
  categories: CategoryRecord[];
  brands: BrandRecord[];
  units: UnitRecord[];
  suppliers: SupplierRecord[];
  clients: ClientRecord[];
  defaultClientId?: string;
  onClose: () => void;
  onSaved?: (item: ItemRecord, mode: "create" | "edit") => void;
}) {
  const [loadedItem, setLoadedItem] = useState<ItemRecord | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;

    getItemAction(itemId)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.item) {
          setLoadedItem(res.item);
          setLoadError("");
        } else {
          setLoadError(res.error || "Failed to load catalog item.");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("Failed to load catalog item.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [itemId, reloadToken]);

  if (isLoading) {
    return (
      <div className="py-12 flex flex-col items-center justify-center gap-3 text-xs text-muted-foreground">
        <Loader2 className="size-6 animate-spin text-primary" />
        <span>Loading catalog item details…</span>
      </div>
    );
  }

  if (loadError || !loadedItem) {
    return (
      <div className="space-y-4 py-4">
        <div className="rounded-xl bg-destructive/10 p-3.5 text-xs font-semibold text-destructive border border-destructive/20 flex items-center gap-2">
          <AlertCircle className="size-4 shrink-0" />
          <span>{loadError || "Failed to load catalog item."}</span>
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl border border-border bg-card text-foreground text-xs font-bold hover:bg-secondary transition-colors cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              setIsLoading(true);
              setLoadError("");
              setReloadToken((n) => n + 1);
            }}
            className="h-9 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition-colors cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <CatalogItemForm
      key={`${loadedItem.id}-${loadedItem.updatedAt}`}
      mode="edit"
      initialItem={loadedItem}
      categories={categories}
      brands={brands}
      units={units}
      suppliers={suppliers}
      clients={clients}
      defaultClientId={defaultClientId}
      onCancel={onClose}
      onSaved={(item, savedMode) => {
        onSaved?.(item, savedMode);
        onClose();
      }}
    />
  );
}

export function NewItemDialog({
  open,
  mode = "create",
  itemId,
  initialDraft,
  onClose,
  categories,
  brands,
  units,
  suppliers,
  clients,
  defaultClientId,
  onCreated,
  onSaved,
}: NewItemDialogProps) {
  const isEdit = mode === "edit";

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit Catalog Item" : "New Catalog Item"}
      maxWidthClass="max-w-2xl"
    >
      {open && !isEdit && (
        <CatalogItemForm
          key="create-new-item"
          mode="create"
          initialDraft={initialDraft}
          categories={categories}
          brands={brands}
          units={units}
          suppliers={suppliers}
          clients={clients}
          defaultClientId={defaultClientId}
          onCancel={onClose}
          onSaved={(item, savedMode) => {
            onCreated?.(item);
            onSaved?.(item, savedMode);
            onClose();
          }}
        />
      )}

      {open && isEdit && itemId && (
        <EditCatalogItemLoader
          key={itemId}
          itemId={itemId}
          categories={categories}
          brands={brands}
          units={units}
          suppliers={suppliers}
          clients={clients}
          defaultClientId={defaultClientId}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </ResponsiveModal>
  );
}
