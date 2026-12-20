import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  backupActionInput,
  getBackupService,
  updateR2BackupSettingsInput,
} from "@/server/modules/backup";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      const service = getBackupService();
      const settings = service.getSettings();
      const url = new URL(request.url);
      if (url.searchParams.get("listRemote") === "1") {
        try {
          const remoteBackups = await service.listRemoteBackups();
          return { ...settings, remoteBackups };
        } catch {
          return { ...settings, remoteBackups: [] };
        }
      }
      return settings;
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
      const input = await parseJsonBody(request, updateR2BackupSettingsInput);
      return getBackupService().updateSettings(input);
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      enforceRateLimit(request, rateLimits.adminTest);
      await requireAdminSession();
      const input = await parseJsonBody(request, backupActionInput);
      const service = getBackupService();
      if (input.action === "test_r2") {
        return service.testR2Connection();
      }
      return service.triggerR2Backup();
    },
    { request },
  );
}
