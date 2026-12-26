import type { MetadataRoute } from "next";
import { loadSafePublicSettings } from "@/server/modules/settings";

export const dynamic = "force-dynamic";

export default function manifest(): MetadataRoute.Manifest {
  const settings = loadSafePublicSettings();
  const name = settings.title || "Folio";
  const shortName = settings.tabTitle || name;
  const description = settings.subtitle || "个人博客与数字花园";

  return {
    name,
    short_name: shortName,
    description,
    start_url: "/",
    display: "standalone",
    background_color: "#faf8f5",
    theme_color: "#1f1d1a",
    lang: settings.language || "zh-CN",
    share_target: {
      action: "/admin/capture",
      method: "GET",
      params: {
        title: "title",
        text: "text",
        url: "url",
      },
    },
    ...(settings.favicon
      ? {
          icons: [
            {
              src: settings.favicon,
              sizes: "any",
              type: "image/png",
            },
          ],
        }
      : {}),
  };
}
