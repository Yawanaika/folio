import { requireAdminSession } from "@/server/auth/guard";
import { getDb } from "@/server/db/client";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { assertWritable } from "@/server/http/write-guard";
import {
  createCommentMailerStore,
  updateCommentNotificationConfigInput,
} from "@/server/modules/comments";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      return createCommentMailerStore(getDb()).getView();
    },
    { request },
  );
}

export async function PUT(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();
      const input = await parseJsonBody(
        request,
        updateCommentNotificationConfigInput,
      );
      return createCommentMailerStore(getDb()).update(input);
    },
    { request },
  );
}
