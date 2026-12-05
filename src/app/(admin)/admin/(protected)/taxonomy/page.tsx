import { getTaxonomyService } from "@/server/modules/taxonomy";
import { TaxonomyClient } from "./TaxonomyClient";

export const dynamic = "force-dynamic";

export default function AdminTaxonomyPage() {
  const taxonomy = getTaxonomyService();
  return (
    <TaxonomyClient
      initialCategories={taxonomy.listCategories()}
      initialTags={taxonomy.listTags()}
    />
  );
}
