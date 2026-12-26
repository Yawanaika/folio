import { getBooksService } from "@/server/modules/books";
import { BooksAdminClient } from "./BooksAdminClient";

export const dynamic = "force-dynamic";

export default function AdminBooksPage() {
  const initialItems = getBooksService().listAdmin();
  return <BooksAdminClient initialItems={initialItems} />;
}
