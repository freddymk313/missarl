"use client";

import type {
  BrandRecord,
  CategoryRecord,
  ItemRecord,
  UnitRecord,
} from "@/lib/db/items";
import type { ClientRecord } from "@/lib/db/clients";
import type { SupplierRecord } from "@/lib/db/suppliers";
import { CatalogItemForm } from "@/components/dashboard/catalog-item-form";
import { ResponsiveModal } from "@/components/dashboard/ui/responsive-modal";

export interface NewItemDialogProps {
  open: boolean;
  onClose: () => void;
  categories: CategoryRecord[];
  brands: BrandRecord[];
  units: UnitRecord[];
  suppliers: SupplierRecord[];
  clients: ClientRecord[];
  defaultClientId?: string;
  onCreated: (item: ItemRecord) => void;
}

export function NewItemDialog({
  open,
  onClose,
  categories,
  brands,
  units,
  suppliers,
  clients,
  defaultClientId,
  onCreated,
}: NewItemDialogProps) {
  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      title="New Catalog Item"
      maxWidthClass="max-w-2xl"
    >
      {open && (
        <CatalogItemForm
          mode="create"
          categories={categories}
          brands={brands}
          units={units}
          suppliers={suppliers}
          clients={clients}
          defaultClientId={defaultClientId}
          onCancel={onClose}
          onSaved={(item) => {
            onCreated(item);
            onClose();
          }}
        />
      )}
    </ResponsiveModal>
  );
}
