import { getDb } from "@/server/db/client";
import { handle } from "@/server/http/handler";
import { redactBlurredUrlsInText } from "@/server/modules/media/blur";
import { getNowService } from "@/server/modules/now";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const data = getNowService().get();
      return {
        ...data,
        markdown: redactBlurredUrlsInText(data.markdown, getDb()),
      };
    },
    { request },
  );
}
