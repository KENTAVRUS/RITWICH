import { invokeBackend } from "./platform";
import type { AccountUsageStats } from "../types";

const pending = new Map<string, Promise<AccountUsageStats>>();
export function fetchAccountStats(accountId: string) {
  const current = pending.get(accountId);
  if (current) return current;
  const request = invokeBackend<AccountUsageStats>("get_account_usage_stats", { accountId })
    .finally(() => pending.delete(accountId));
  pending.set(accountId, request);
  return request;
}
