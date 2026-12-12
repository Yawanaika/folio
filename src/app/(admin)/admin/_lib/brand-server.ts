import "server-only";
import { getSettingsService } from "@/server/modules/settings";
import {
  DEFAULT_HERO_SIGNATURE,
  type HeroSignatureConfig,
} from "@/server/modules/settings/contracts";

export function loadAdminBrand(): {
  title: string;
  signature: HeroSignatureConfig;
} {
  try {
    const settings = getSettingsService().getPublic();
    return {
      title: settings.title,
      signature: settings.hero.signature,
    };
  } catch {
    return {
      title: "Folio",
      signature: DEFAULT_HERO_SIGNATURE,
    };
  }
}
