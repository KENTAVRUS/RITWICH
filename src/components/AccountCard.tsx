import { networkFailure, retryMs } from "../lib/usageRecovery";
import { Glyph } from "./Glyph";
import { useCallback, useState, useRef, useEffect } from "react";
import type { AccountResetCredits, AccountWithUsage } from "../types";
import { invokeBackend } from "../lib/platform";
import { AccountUsageStats } from "./AccountUsageStats";
import { ResetCreditsMenu } from "./ResetCreditsMenu";
import { getResetCreditsDisplayCount, queueResetCreditsCheck } from "../lib/resetCredits";
import { needsRelogin } from "../lib/usageError";
import { MaskIcon } from "./MaskIcon";
import { UsageBar } from "./UsageBar";

const RESET_CREDITS_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;
const USAGE_STATS_OPEN_STORAGE_KEY_PREFIX = "usage-stats-open:";

interface AccountCardProps {
  account: AccountWithUsage;
  onSwitch: () => void;
  onRelogin?: () => void;
  onWarmup: () => Promise<void>;
  onDelete: () => void;
  onRefresh: () => Promise<unknown>;
  onRename: (newName: string) => Promise<void>;
  switching?: boolean;
  switchDisabled?: boolean;
  /** The switch has to close the app first. */
  appRunning?: boolean;
  warmingUp?: boolean;
  masked?: boolean;
  onToggleMask?: () => void;
  autoWarmupEnabled?: boolean;
  autoWarmupManagedByAll?: boolean;
  autoWarmupLabel?: string;
  onToggleAutoWarmup?: () => void;
}

function formatLastRefresh(date: Date | null): string {
  if (!date) return "ещё не обновлялось";
  const now = new Date();
  const diff = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (diff < 5) return "только что";
  if (diff < 60) return `${diff} с назад`;
  if (diff < 3600) return `${Math.floor(diff / 60)} мин назад`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ч назад`;
  return date.toLocaleDateString();
}

function getSubscriptionStatus(timestamp: string | null | undefined): {
  label: string;
  className: string;
} {
  if (!timestamp) {
    return {
      label: "Срок неизвестен",
      className: "text-gray-400 dark:text-gray-500",
    };
  }

  const expiryDate = new Date(timestamp);
  const formattedDate = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(expiryDate);

  const remainingMs = expiryDate.getTime() - Date.now();
  if (remainingMs <= 0) {
    return {
      label: `Истекла ${formattedDate}`,
      className: "text-red-500 dark:text-red-400",
    };
  }

  if (remainingMs <= 3 * 24 * 60 * 60 * 1000) {
    return {
      label: `До ${formattedDate}`,
      className: "text-red-500 dark:text-red-400",
    };
  }

  if (remainingMs <= 7 * 24 * 60 * 60 * 1000) {
    return {
      label: `До ${formattedDate}`,
      className: "text-amber-500 dark:text-amber-400",
    };
  }

  return {
    label: `До ${formattedDate}`,
    className: "text-gray-400 dark:text-gray-500",
  };
}

function BlurredText({ children, blur }: { children: React.ReactNode; blur: boolean }) {
  return (
    <span
      className={`transition-all duration-200 select-none ${blur ? "blur-sm" : ""}`}
      style={blur ? { userSelect: "none" } : undefined}
    >
      {children}
    </span>
  );
}

export function AccountCard({
  account,
  onSwitch,
  onRelogin,
  onWarmup,
  onDelete,
  onRefresh,
  onRename,
  switching,
  switchDisabled,
  appRunning = false,
  warmingUp,
  masked = false,
  onToggleMask,
  autoWarmupEnabled = false,
  autoWarmupManagedByAll = false,
  autoWarmupLabel,
  onToggleAutoWarmup,
}: AccountCardProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(
    account.usage && !account.usage.error ? new Date() : null
  );
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(account.name);
  const [codexResetCredits, setResetCredits] = useState<AccountResetCredits | null>(null);
  const [resetOffline, setResetOffline] = useState(false);
  const offline = networkFailure(account.usage?.error);
  const saved = offline || !account.usage ? account.savedQuota : undefined;
  const [resetCreditsError, setResetCreditsError] = useState(false);
  const [resetCreditsFailures, setResetCreditsFailures] = useState(0);
  const [resetCreditsLoading, setResetCreditsLoading] = useState(false);
  const [statsOpen, setStatsOpen] = useState<boolean>(() => {
    if (typeof window === "undefined") return account.is_active;
    try {
      const stored = window.localStorage.getItem(
        `${USAGE_STATS_OPEN_STORAGE_KEY_PREFIX}${account.id}`
      );
      if (stored !== null) return stored === "1";
    } catch {
      // Fall back to default.
    }
    return account.is_active;
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const resetRequestSeq = useRef(0);

  const toggleStatsOpen = () => {
    setStatsOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          `${USAGE_STATS_OPEN_STORAGE_KEY_PREFIX}${account.id}`,
          next ? "1" : "0"
        );
      } catch {
        // Ignore storage errors; stats still toggle for the current session.
      }
      return next;
    });
  };

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  useEffect(() => {
    if (account.usage && !account.usage.error) {
      setLastRefresh(new Date(account.savedQuota?.at ?? Date.now()));
    } else { setLastRefresh(null); }
  }, [account.usage, account.savedQuota]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefresh();
      void loadResetCredits();
    } catch (error) {
      // The quota error and its retry state are rendered on this card.
      if (!networkFailure(error)) console.warn("Quota refresh failed", error);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleRename = async () => {
    const trimmed = editName.trim();
    if (trimmed && trimmed !== account.name) {
      try {
        await onRename(trimmed);
      } catch {
        setEditName(account.name);
      }
    } else {
      setEditName(account.name);
    }
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleRename();
    } else if (e.key === "Escape") {
      setEditName(account.name);
      setIsEditing(false);
    }
  };

  const planDisplay = account.plan_type
    ? account.plan_type.charAt(0).toUpperCase() + account.plan_type.slice(1)
    : account.auth_mode === "api_key"
      ? "API Key"
      : "Unknown";

  const showSubscriptionStatus =
    account.auth_mode === "chat_g_p_t" && account.plan_type?.toLowerCase() !== "free";
  const subscriptionStatus = getSubscriptionStatus(account.subscription_expires_at);
  const resetCredits = codexResetCredits ?? account.usage?.reset_credits ?? null;
  const compactResetCredits = !account.is_active;
  const hasResetCredits = getResetCreditsDisplayCount(resetCredits) > 0;

  const loadResetCredits = useCallback(async () => {
    const requestId = ++resetRequestSeq.current;

    if (account.auth_mode !== "chat_g_p_t") {
      setResetCredits(null);
      setResetCreditsError(false);
      return;
    }

    setResetCreditsLoading(true);
    try {
      const credits = await queueResetCreditsCheck(() =>
        invokeBackend<AccountResetCredits>("get_account_reset_credits", {
          accountId: account.id,
        })
      );
      if (requestId !== resetRequestSeq.current) return;
      setResetCredits(credits);
      setResetCreditsError(false);
      setResetCreditsFailures(0);
    } catch (error) {
      if (requestId !== resetRequestSeq.current) return;
      console.warn("Could not check reset credits:", error);
      // Preserve the last confirmed count rather than implying zero resets.
      setResetOffline(networkFailure(error));
      setResetCreditsError(true);
      setResetCreditsFailures((failures) => Math.min(failures + 1, 4));
    } finally {
      if (requestId === resetRequestSeq.current) setResetCreditsLoading(false);
    }
  }, [account.auth_mode, account.id]);

  useEffect(() => {
    setResetCredits(null);
    setResetCreditsError(false);
    setResetCreditsFailures(0);

    void loadResetCredits();
    const timer = window.setInterval(() => {
      void loadResetCredits();
    }, RESET_CREDITS_REFRESH_INTERVAL_MS);

    return () => {
      resetRequestSeq.current += 1;
      window.clearInterval(timer);
    };
  }, [loadResetCredits]);

  useEffect(() => {
    if (!resetCreditsError || resetCreditsLoading) return;
    const retry = () => void loadResetCredits();
    if (resetOffline) window.addEventListener("online", retry);
    const delay = retryMs[resetCreditsFailures-1];
    const timer = delay ? window.setTimeout(retry, resetOffline ? delay : delay * 60) : undefined;
    return () => {
      window.removeEventListener("online", retry);
      window.clearTimeout(timer);
    };
  }, [loadResetCredits, resetCreditsError, resetCreditsFailures, resetOffline, resetCreditsLoading]);

  return (
    <div
      className="rw-account relative"
      data-current={account.is_active}
    >
      {/* Header: only action buttons and plan badge reserve space beside the name.
          On the narrow cards the reset-credit pill gets a row of its own; on the
          full-width active card it sits beside the plan badge and wraps to its
          own line when the window is too narrow for both. */}
      <div className="mb-3 min-w-0">
        <div className="mb-1 flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {account.is_active && (
              <Glyph name="check" />
            )}
            {isEditing ? (
              <input
                ref={inputRef}
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                onBlur={handleRename}
                onKeyDown={handleKeyDown}
                className="min-w-0 w-full rounded border border-gray-300 bg-gray-100 px-2 py-0.5 font-semibold text-gray-900 focus:border-gray-500 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:focus:border-gray-500"
              />
            ) : (
              <h3
                className="min-w-0 flex-1 truncate cursor-pointer font-semibold text-gray-900 hover:text-gray-600 dark:text-gray-100 dark:hover:text-gray-300"
                onClick={() => {
                  if (masked) return;
                  setEditName(account.name);
                  setIsEditing(true);
                }}
                title={masked ? undefined : `${account.name} — нажмите для переименования`}
              >
                <BlurredText blur={masked}>{account.name}</BlurredText>
              </h3>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2">
            {/* Refresh */}
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="p-1 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors disabled:opacity-50"
              title="Обновить лимиты"
            >
              <span className={`inline-block h-4 w-4 text-base leading-none ${isRefreshing ? "animate-spin" : ""}`}><Glyph name="refresh" /></span>
            </button>
            {/* Eye toggle */}
            {onToggleMask && (
              <button
                onClick={onToggleMask}
                className="p-1 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                title={masked ? "Показать данные" : "Скрыть данные"}
              >
                <MaskIcon masked={masked} />
              </button>
            )}
            {/* Plan badge */}
            <span
              className="rw-plan"
            >
              {planDisplay}
            </span>
          </div>

          {hasResetCredits && !compactResetCredits && (
            <div className="flex basis-full justify-end md:basis-auto">
              <ResetCreditsMenu compact={false} resetCredits={resetCredits} />
            </div>
          )}
        </div>

        {account.email && account.email !== account.name && (
          <p className="min-w-0 truncate text-sm text-gray-500 dark:text-gray-400">
            <BlurredText blur={masked}>{account.email}</BlurredText>
          </p>
        )}
        {hasResetCredits && compactResetCredits && (
          <div className="mt-1 flex min-w-0 justify-end">
            <ResetCreditsMenu
              compact={compactResetCredits}
              resetCredits={resetCredits}
            />
          </div>
        )}
        {resetCreditsError && !(resetOffline && offline) && (
          <button
            type="button"
            onClick={() => void loadResetCredits()}
            disabled={resetCreditsLoading}
            title="Reset credits could not be checked. Your reset count may be out of date."
            className="mt-1 text-[11px] text-amber-700 underline decoration-dotted disabled:opacity-50 dark:text-amber-300"
          >
            {resetCreditsLoading ? "Проверка…" : resetOffline ? "Сбросы · ожидание подключения…" : "Сбросы не проверены · Повторить"}
          </button>
        )}
      </div>

      {/* Usage */}
      <div className="mb-3">
        {offline && <div role="status" className="text-xs rw-meta py-1">Ожидание подключения…</div>}
        {(!offline || saved) && <UsageBar
          usage={saved?.usage ?? account.usage}
          loading={isRefreshing || account.usageLoading}
        />}
      </div>

      {account.auth_mode === "chat_g_p_t" && needsRelogin(account.usage?.error) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          <span>Требуется повторный вход.</span>
          <button
            onClick={onRelogin}
            disabled={switching || switchDisabled}
            className="rounded-lg border border-amber-300 px-3 py-1.5 font-medium hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/40 disabled:opacity-50"
          >
            Войти снова
          </button>
        </div>
      )}

      {/* Last refresh time */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-3">
        <div className="text-gray-400 dark:text-gray-500">
          {saved ? "Сохранённые лимиты · " + formatLastRefresh(new Date(saved.at)) : lastRefresh ? "Обновлено " + formatLastRefresh(lastRefresh) : "Ещё не обновлялось"}
        </div>
        {showSubscriptionStatus && (
          <div className={`text-right ${subscriptionStatus.className}`}>
            {subscriptionStatus.label}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="rw-actions">
        {account.is_active ? (
          <button
            disabled
            className="rw-current-account flex-1 px-4 py-2 text-sm font-medium rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-700 cursor-default"
          >
            <Glyph name="check" /> Активен
          </button>
        ) : (
          <button
            onClick={onSwitch}
            disabled={switching || switchDisabled}
            className={`flex-1 flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
              appRunning
                ? "bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 text-blue-800 dark:text-blue-300"
                : "bg-gray-900 hover:bg-gray-800 dark:bg-gray-100 dark:hover:bg-gray-200 text-white dark:text-gray-900"
            }`}
            title={
              appRunning
                  ? `Закрыть процессы Codex и сменить аккаунт`
                  : undefined
            }
          >
            {!appRunning && !switching && <Glyph name="swap" />}
            {appRunning && !switching && (
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.3 3.9 1.8 18.1A2 2 0 003.5 21h17a2 2 0 001.7-2.9L13.7 3.9a2 2 0 00-3.4 0Z" />
              </svg>
            )}
            {switching ? "Переключение…" : "Переключить"}
          </button>
        )}
        <button
          onClick={() => {
            void onWarmup();
          }}
          disabled={warmingUp}
          className={`px-3 py-2 text-sm rounded-lg transition-colors ${
            warmingUp
              ? "bg-amber-100 dark:bg-amber-900/30 text-amber-500 dark:text-amber-300"
              : "bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-300"
          }`}
          title={warmingUp ? "Отправка запроса…" : "Прогреть аккаунт"}
        >
          <Glyph name="warm" />
        </button>
        {onToggleAutoWarmup && (
          <button
            onClick={onToggleAutoWarmup}
            aria-pressed={autoWarmupEnabled}
            disabled={autoWarmupManagedByAll}
            className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              autoWarmupEnabled
                ? "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300"
                : "bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300"
            } disabled:opacity-60`}
            title={
              autoWarmupManagedByAll
                ? "Автопрогрев включён для всех"
                : autoWarmupEnabled
                  ? "Отключить автопрогрев"
                : "Включить автопрогрев"
            }
          >
            <span className="flex items-center gap-1">
              <Glyph name="auto" />
              <span className="rw-auto-label">{autoWarmupLabel === "off" ? "выкл." : autoWarmupLabel === "on" ? "вкл." : autoWarmupLabel}</span>
            </span>
          </button>
        )}
        {account.auth_mode && (
          <button
            onClick={toggleStatsOpen}
            aria-expanded={statsOpen}
            className={`px-3 py-2 text-sm rounded-lg transition-colors ${
              statsOpen
                ? "bg-indigo-50 dark:bg-indigo-900/20 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300"
                : "bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300"
            }`}
            title={statsOpen ? "Скрыть статистику" : "Показать статистику"}
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M4 19V5" strokeLinecap="round" />
              <path d="M4 19h16" strokeLinecap="round" />
              <path d="M8 15l3-4 3 2 4-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        <button
          onClick={onDelete}
          className="px-3 py-2 text-sm rounded-lg bg-red-50 dark:bg-red-900/20 hover:bg-red-100 dark:hover:bg-red-900/40 text-red-600 dark:text-red-300 transition-colors"
          title="Удалить аккаунт"
        >
          <Glyph name="close" />
        </button>
      </div>

      {account.auth_mode && (
        <AccountUsageStats
          accountId={account.id}
          enabled={account.auth_mode === "chat_g_p_t"}
          open={statsOpen}
          usage={account.usage}
          usageLoading={account.usageLoading}
        />
      )}
    </div>
  );
}
