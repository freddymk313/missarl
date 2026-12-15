import { requireSession } from "@/lib/auth";
import { getClients } from "@/lib/db/clients";
import {
  getItems,
  getItemCategories,
  getBrands,
  getUnits,
} from "@/lib/db/items";
import { getSuppliers } from "@/lib/db/suppliers";
import { PageHeader } from "@/components/dashboard/ui/page-header";
import { RFQImporter } from "@/components/dashboard/rfq-importer";

export default async function ImportRfqQuotationPage({
  searchParams,
}: {
  searchParams: Promise<{ clientId?: string }>;
}) {
  await requireSession(["SUPER_ADMIN", "ADMIN"]);
  const { clientId } = await searchParams;

  const [clients, items, categories, brands, units, suppliers] =
    await Promise.all([
      getClients(),
      getItems({ activeOnly: true }),
      getItemCategories(),
      getBrands(),
      getUnits(),
      getSuppliers(),
    ]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <PageHeader
        title="Import a Customer RFQ with Gemini"
        description="Analyze a PDF or image of a customer RFQ, match items by designation and description, create any missing items, and then pre-fill the quote in the original order."
      />

      <RFQImporter
        clients={clients}
        initialItems={items}
        categories={categories}
        brands={brands}
        units={units}
        suppliers={suppliers}
        preselectedClientId={clientId}
      />
    </div>
  );
}
