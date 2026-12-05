import { AsyncLocalStorage } from "node:async_hooks";

export interface AuditActor {
  id: number;
  username: string;
}

export interface RequestAuditContext {
  actor?: AuditActor;
}

const storage = new AsyncLocalStorage<RequestAuditContext>();

export function runWithAuditContext<T>(
  context: RequestAuditContext,
  fn: () => T,
): T {
  return storage.run(context, fn);
}

export function setAuditActor(actor: AuditActor): void {
  const store = storage.getStore();
  if (store) {
    store.actor = actor;
  }
}

export function getAuditActor(): AuditActor | undefined {
  return storage.getStore()?.actor;
}
