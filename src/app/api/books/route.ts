import { handle } from "@/server/http/handler";
import { getBooksService } from "@/server/modules/books";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(async () => getBooksService().listPublic(), { request });
}
