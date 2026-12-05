import { z } from "zod";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateSiteSettings } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getExternalLinksService,
  updateExternalLinkInput,
} from "@/server/modules/external-links";

export const dynamic = "force-dynamic";

const idParam = z.coerce.number().int().min(1);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const id = idParam.parse((await context.params).id);
      const input = await parseJsonBody(request, updateExternalLinkInput);
      const updated = getExternalLinksService().update(id, input);
      revalidateSiteSettings();
      return updated;
    },
    { request },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const id = idParam.parse((await context.params).id);
      getExternalLinksService().delete(id);
      revalidateSiteSettings();
      return { ok: true, id };
    },
    { request },
  );
}
