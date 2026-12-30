import type { UsageInfo } from "../types";

export const retryMs = [5000, 15000, 30000];

export function networkFailure(error: unknown): boolean {
  const text = String(error);
  if (/\b(?:401|403|429|invalid_grant)\b|refresh_token_|missing refresh token|too many requests/i.test(text)) return false;
  return /failed to send GET request|error sending request|failed to fetch|fetch failed|networkerror|network (?:error|unreachable)|offline|dns error|timed? ?out|connection (?:refused|reset|closed)|os error 100(?:51|60|65)/i.test(text);
}

export function quotaRetries(schedule: (fn: () => void, ms: number) => () => void) {
  const waiting = new Map<string, () => void>();
  const attempts = new Map<string, number>();
  function clear(id: string) {
    waiting.get(id)?.();
    waiting.delete(id);
    attempts.delete(id);
  }
  return {
    clear,
    pending: (id: string) => waiting.has(id),
    failed(id: string, retry: () => void) {
      if (waiting.has(id)) return;
      const n = attempts.get(id) ?? 0;
      if (n >= retryMs.length) return;
      attempts.set(id, n+1);
      waiting.set(id, schedule(() => {
        waiting.delete(id);
        retry();
      }, retryMs[n]));
    },
    stop() { for (const id of attempts.keys()) clear(id); },
  };
}

export type Snapshot = { at: number; usage: UsageInfo };
const key = (id: string) => "ritwich.quota.v1." + id;

// Keep only display fields. Never feed these readings to switching or warm-up logic.
export function saveQuota(u: UsageInfo, at = Date.now()): Snapshot | undefined {
  if (u.error || (u.primary_used_percent == null && u.secondary_used_percent == null && !u.windows?.length)) return;
  const usage: UsageInfo = {
    account_id: u.account_id, plan_type: null, error: null,
    primary_used_percent: u.primary_used_percent, primary_window_minutes: u.primary_window_minutes,
    primary_resets_at: u.primary_resets_at, secondary_used_percent: u.secondary_used_percent,
    secondary_window_minutes: u.secondary_window_minutes, secondary_resets_at: u.secondary_resets_at,
    windows: u.windows?.map(({id,label,used_percent,window_minutes,resets_at}) =>
      ({id,label,used_percent,window_minutes,resets_at})),
    has_credits: null, unlimited_credits: null, credits_balance: null,
  };
  const entry = {at, usage};
  try { localStorage.setItem(key(u.account_id), JSON.stringify(entry)); } catch { /* storage disabled */ }
  return entry;
}

export function forgetQuota(id: string) {
  try { localStorage.removeItem(key(id)); } catch { /* storage disabled */ }
}

export function readQuota(id: string, now = Date.now()): Snapshot | undefined {
  try {
    const {at, usage: u}: Snapshot = JSON.parse(localStorage.getItem(key(id)) ?? "null");
    if (u.account_id !== id || !Number.isFinite(at) || at > now || now-at > 7*86400000) return;
    if (u.primary_resets_at && u.primary_resets_at*1000 <= now) u.primary_used_percent = null;
    if (u.secondary_resets_at && u.secondary_resets_at*1000 <= now) u.secondary_used_percent = null;
    u.windows = u.windows?.filter(w => !w.resets_at || w.resets_at*1000 > now);
    if (u.primary_used_percent != null || u.secondary_used_percent != null || u.windows?.length) return {at,usage:u};
  } catch { /* absent or unreadable cache */ }
}
