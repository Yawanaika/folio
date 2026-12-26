import "server-only";
import { getDb } from "@/server/db/client";
import { createCommentsService } from "./service";

export function getCommentsService() {
  return createCommentsService(getDb());
}

export * from "./contracts";
export {
  deliverCommentWebhook,
  notifyCommentCreatedAsync,
  signCommentWebhook,
} from "./notify";
export {
  buildUnsubscribeToken,
  createCommentMailerStore,
  dispatchReplyEmail,
  notifyCommentReplyEmailAsync,
  sendEmailWithDiagnostic,
  verifyUnsubscribeToken,
  type RuntimeMailConfig,
} from "./mailer";
export { verifyTurnstileToken } from "./turnstile";
export { createCommentsService } from "./service";
