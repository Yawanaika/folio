import { getImagebedService } from "@/server/modules/imagebed";
import { getMediaService } from "@/server/modules/media";
import { MediaClient } from "./MediaClient";

export const dynamic = "force-dynamic";

export default function AdminMediaPage() {
  const initialData = getMediaService().list({ page: 1, size: 24 });
  const imagebed = getImagebedService().getSettings();
  return <MediaClient initialData={initialData} imagebed={imagebed} />;
}
