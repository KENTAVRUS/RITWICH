import { traySwitch } from "./lib/manualSwitch";
import { Glyph } from "./components/Glyph";
import { QuotaMeter, formatExactResetTime, formatResetTime, formatWindowDuration } from "./components/UsageBar";
import { useAppearance } from "./hooks/useAppearance";
import { useCallback, useEffect, useState } from "react";
import type {
  AccountInfo,
  AccountUsageStats,
  DockDisplayMode,
  UsageInfo,
} from "./types";
const RUNNING_GUARD_PREFIX = "Cannot switch accounts while";
import { invokeBackend, isTauriRuntime } from "./lib/platform";
import {
  applyTheme,
  syncThemeFromStorage,
  THEME_CHANGED_EVENT,
  type ThemeMode,
} from "./lib/theme";
import {
  AUTO_WARMUP_ALL_CHANGED_EVENT,
  readAutoWarmupAllEnabled,
  writeAutoWarmupAllEnabled,
} from "./lib/autoWarmup";

const TRAY_REFRESH_EVENT = "tray-refresh";
const ACCOUNTS_CHANGED_EVENT = "accounts-changed";
const SWITCH_ACCOUNT_BLOCKED_EVENT = "switch-account-blocked";

function formatError(err: unknown): string {
  if (!err) return "Неизвестная ошибка";
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return "Неизвестная ошибка";
  }
}

// "plus" -> "Plus". Returns null when there is no usable plan label.
function formatPlan(plan: string | null): string | null {
  const trimmed = plan?.trim();
  if (!trimmed) return null;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

const tokenFormatter = new Intl.NumberFormat("ru-RU", {
  notation: "compact", maximumFractionDigits: 1,
});

function dayKey(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() - offset);
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sumDailyTokens(stats: AccountUsageStats, days: number): number {
  const keys = new Set(Array.from({ length: days }, (_, index) => dayKey(index)));
  return stats.daily.reduce((total, day) => (keys.has(day.date) ? total + day.tokens : total), 0);
}

function retainUsageForAccounts<T extends { id: string }>(
  usageById: Record<string, UsageInfo>,
  accounts: T[]
): Record<string, UsageInfo> {
  return Object.fromEntries(
    accounts.flatMap((account) =>
      usageById[account.id] ? [[account.id, usageById[account.id]]] : []
    )
  );
}

interface ShownWindow {
  label: string;
  used: number;
  resetAt: number | null;
}

function shownWindows(usage: UsageInfo | undefined): ShownWindow[] {
  if (!usage || usage.error) return [];
  const windows: ShownWindow[] = [];
  if (usage.primary_used_percent != null) {
    windows.push({
      label: formatWindowDuration(usage.primary_window_minutes) || "Сессия",
      used: usage.primary_used_percent, resetAt: usage.primary_resets_at,
    });
  }
  if (usage.secondary_used_percent != null) {
    windows.push({
      label: formatWindowDuration(usage.secondary_window_minutes) || "Неделя",
      used: usage.secondary_used_percent, resetAt: usage.secondary_resets_at,
    });
  }
  for (const w of usage.windows ?? []) {
    if (w.id === "five_hour" && usage.primary_used_percent != null) continue;
    if (w.id === "seven_day" && usage.secondary_used_percent != null) continue;
    if (w.used_percent != null) windows.push({
      label: w.label, used: w.used_percent, resetAt: w.resets_at,
    });
  }
  return windows;
}

function TrayMenu() {
  const { outline, meterStyle, reloadAppearance } = useAppearance();
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [usageById, setUsageById] = useState<Record<string, UsageInfo>>({});
  const [statsById, setStatsById] = useState<Record<string, AccountUsageStats>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [autoWarmupAllEnabled, setAutoWarmupAllEnabled] = useState(readAutoWarmupAllEnabled);
  const [dockDisplayMode, setDockDisplayMode] = useState<DockDisplayMode | null>(null);

  const [maskedIds, setMaskedIds] = useState(new Set<string>());

  const loadUsage = useCallback(async (list: AccountInfo[]) => {
    await Promise.all(
      list.map(async (account) => {
        try {
          const usage = await invokeBackend<UsageInfo>("get_usage", {
            accountId: account.id,
          });
          setUsageById((prev) => ({ ...prev, [account.id]: usage }));
        } catch (err) {
          setUsageById((prev) => ({
            ...prev,
            [account.id]: {
              account_id: account.id,
              plan_type: account.plan_type,
              primary_used_percent: null,
              primary_window_minutes: null,
              primary_resets_at: null,
              secondary_used_percent: null,
              secondary_window_minutes: null,
              secondary_resets_at: null,
              has_credits: null,
              unlimited_credits: null,
              credits_balance: null,
              error: formatError(err),
            },
          }));
        }
      })
    );
  }, []);
  const loadActiveStats = useCallback(async (list: AccountInfo[]) => {
    const active = list.find((account) => account.is_active);
    if (!active) return;

    try {
      const stats = await invokeBackend<AccountUsageStats>("get_account_usage_stats", {
        accountId: active.id,
      });
      setStatsById((prev) => ({ ...prev, [active.id]: stats }));
    } catch (err) {
      setStatsById((prev) => ({
        ...prev,
        [active.id]: {
          account_id: active.id,
          available: false,
          source: "Codex usage stats via ChatGPT backend",
          generated_at: null,
          stats_as_of: null,
          summary: {
            lifetime_tokens: null,
            peak_daily_tokens: null,
            longest_task_seconds: null,
            current_streak_days: null,
            longest_streak_days: null,
          },
          activity: {
            fast_mode_percent: null,
            reasoning_effort: null,
            reasoning_effort_percent: null,
            skills_explored: null,
            total_skills_used: null,
            total_threads: null,
          },
          daily: [],
          top_invocations: [],
          reset_credits: null,
          error: formatError(err),
        },
      }));
    }
  }, []);

  const loadDockDisplayMode = useCallback(async () => {
    try {
      const mode = await invokeBackend<DockDisplayMode | null>("get_dock_display_mode");
      setDockDisplayMode(mode);
    } catch {
      setDockDisplayMode(null);
    }
  }, []);

  const loadCodex = useCallback(async () => {
    try {
      void loadDockDisplayMode();
      const [list, hidden] = await Promise.all([
        invokeBackend<AccountInfo[]>("list_accounts"),
        invokeBackend<string[]>("get_masked_account_ids"),
      ]);
      setMaskedIds(new Set(hidden));
      setAccounts(list);
      setUsageById((prev) => retainUsageForAccounts(prev, list));
      setError(null);
      void loadUsage(list);
      void loadActiveStats(list);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [loadActiveStats, loadDockDisplayMode, loadUsage]);

  const load = loadCodex;
  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
        const list = await invokeBackend<AccountInfo[]>("list_accounts");
        setAccounts(list);
        setUsageById((prev) => retainUsageForAccounts(prev, list));
        setError(null);
        await Promise.all([loadUsage(list), loadActiveStats(list)]);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setRefreshing(false);
    }
  }, [loadActiveStats, loadUsage]);

  const handleAutoWarmupToggle = useCallback(async () => {
    const next = !autoWarmupAllEnabled;
    setAutoWarmupAllEnabled(next);
    try {
      if (isTauriRuntime()) {
        await invokeBackend("set_auto_warmup_config", { enabledAll: next });
      }
      writeAutoWarmupAllEnabled(next);
      if (isTauriRuntime()) {
        const { emit } = await import("@tauri-apps/api/event");
        await emit(AUTO_WARMUP_ALL_CHANGED_EVENT, next);
      }
    } catch (err) {
      setAutoWarmupAllEnabled(!next);
      setError(formatError(err));
    }
  }, [autoWarmupAllEnabled]);

  const handleDockDisplayMode = useCallback(
    async (mode: DockDisplayMode) => {
      const previous = dockDisplayMode;
      setDockDisplayMode(mode);
      try {
        const next = await invokeBackend<DockDisplayMode | null>("set_dock_display_mode", {
          mode,
        });
        setDockDisplayMode(next);
      } catch (err) {
        setDockDisplayMode(previous);
        setError(formatError(err));
      }
    },
    [dockDisplayMode]
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    const unlisteners: (() => void)[] = [];

    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      const keep = (unlisten: () => void) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      };
      keep(
        await listen(TRAY_REFRESH_EVENT, () => {
          syncThemeFromStorage();
          reloadAppearance();
          setAutoWarmupAllEnabled(readAutoWarmupAllEnabled());
          void load();
        })
      );
      keep(
        await listen(ACCOUNTS_CHANGED_EVENT, () => {
          void load();
        })
      );
      keep(
        await listen<ThemeMode>(THEME_CHANGED_EVENT, ({ payload }) => {
          if (payload === "light" || payload === "dark") {
            applyTheme(payload);
          }
        })
      );
      keep(
        await listen<boolean>(AUTO_WARMUP_ALL_CHANGED_EVENT, ({ payload }) => {
          if (typeof payload === "boolean") {
            setAutoWarmupAllEnabled(payload);
          }
        })
      );
    })();

    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, [load, reloadAppearance]);

  const handleSwitch = useCallback(
    async (account: { id: string; is_active: boolean }) => {
      if (account.is_active) {
        void invokeBackend("hide_tray_window");
        return;
      }
      try {
        setSwitchingId(account.id);
        setError(null);
        const { emit } = await import("@tauri-apps/api/event");
        await traySwitch(
          async () => navigator.userAgent.includes("Windows") && await invokeBackend<boolean>("live_desktop_available"),
          async () => {
            await invokeBackend("switch_account", { accountId: account.id });
            await emit(ACCOUNTS_CHANGED_EVENT);
            await invokeBackend("hide_tray_window");
          },
          async () => {
            await invokeBackend("open_main_window");
            await emit(SWITCH_ACCOUNT_BLOCKED_EVENT, { accountId: account.id });
          },
          error => formatError(error).startsWith(RUNNING_GUARD_PREFIX),
        );
      } catch (err) {
        setError(formatError(err));
      } finally {
        setSwitchingId(null);
      }
    },
    []
  );

  const renderWindowBars = (windows: ShownWindow[]) => windows.map((w, index) => {
    const remaining = Math.min(100, Math.max(0, 100 - w.used));
    const reset = formatResetTime(w.resetAt);
    return (
      <span className="rt-window" key={w.label + index} title={formatExactResetTime(w.resetAt)}>
        <span className="rt-line">
          <span className="truncate">{w.label}</span>
          <span className="shrink-0">{remaining.toFixed(0)}%
            {reset && <span className="rw-meta"> · {reset === "now" ? "сброс сейчас" : `сброс через ${reset}`}</span>}
          </span>
        </span>
        <QuotaMeter value={remaining} label={`Осталось · ${w.label}`} />
      </span>
    );
  });

  const renderRow = (
    account: Pick<AccountInfo, "id" | "name" | "email" | "plan_type" | "is_active">,
    usage: UsageInfo | undefined,
    {
      isCurrent,
      isMasked = false,
      stats,
    }: {
      isCurrent: boolean;
      isMasked?: boolean;
      stats?: AccountUsageStats;
    }
  ) => {
    const masked = isMasked ? "blur-sm select-none" : "";
    const plan = formatPlan(account.plan_type);
    const windows = shownWindows(usage);

    return (
      <button
        key={account.id}
        onClick={() => void handleSwitch(account)}
        disabled={switchingId !== null}
        className="rt-row"
        aria-current={isCurrent}
        aria-busy={switchingId === account.id}
      >
        <span className="rt-line rt-title">
          {isCurrent && <><Glyph name="check" /><span className="sr-only">Активный аккаунт</span></>}
          <span className={`truncate flex-1 ${masked}`}>{isMasked ? "Скрытый аккаунт" : account.name}</span>
          {switchingId === account.id && <span className="animate-spin"><Glyph name="refresh" /></span>}
          {plan && <span className="rw-plan">{plan}</span>}
        </span>
        {windows.length ? renderWindowBars(windows) : (
          <span className="block truncate rw-meta">
            {usage?.error ? "Лимиты недоступны" : !usage ? "Загрузка лимитов…" :
              !isMasked && account.email ? account.email : "Нет данных о лимитах"}
          </span>
        )}
        {isCurrent && stats?.available && (
          <span className="rt-stats">
            {[1, 7].map(days => (
              <span key={days}>
                <span className="rw-meta">{days === 1 ? "Сегодня" : "За неделю"}</span>
                <strong>{tokenFormatter.format(sumDailyTokens(stats, days))}</strong>
              </span>
            ))}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="rw-app rt-shell" data-outline={outline} data-meter={meterStyle}>
      <div className="rt-head">
        <img src="/RITWICH.svg" width="20" height="20" alt="" />
        <strong className="mr-auto">RITWICH</strong>
        <button onClick={handleAutoWarmupToggle} disabled={!accounts.length}
          aria-pressed={autoWarmupAllEnabled}
          title={autoWarmupAllEnabled ? "Отключить автопрогрев" : "Включить автопрогрев"}>
          <Glyph name="auto" /> Авто {autoWarmupAllEnabled ? "вкл." : "выкл."}
        </button>
        <button onClick={handleRefresh} disabled={refreshing} title="Обновить лимиты" aria-label="Обновить лимиты">
          <span className={refreshing ? "animate-spin" : ""}><Glyph name="refresh" /></span>
        </button>
      </div>
      <div className="rt-scroll">
        <div className="rt-list">
        {loading ? (
          <div className="px-2 py-6 text-center text-xs text-gray-500 dark:text-gray-400">
            Загрузка…
          </div>
        ) : (
          accounts.length === 0 ? (
            <div className="px-2 py-6 text-center text-xs text-gray-500 dark:text-gray-400">
              Нет сохранённых аккаунтов
            </div>
          ) : (
            accounts.map((account) =>
              renderRow(account, usageById[account.id], {
                isCurrent: account.is_active,
                isMasked: maskedIds.has(account.id), stats: statsById[account.id],
              })
            )
          )
        )}
        </div>
      </div>

      {error && (
        <div role="alert" className="max-h-20 overflow-auto break-words px-3 py-2 text-xs">
          {error}
        </div>
      )}

      {dockDisplayMode && (
        <div className="flex items-center gap-1 border-t border-gray-100 px-1.5 py-1.5 dark:border-gray-800">
          <span className="px-1.5 text-[11px] font-medium text-gray-500 dark:text-gray-400">
            Dock
          </span>
          <button
            onClick={() => void handleDockDisplayMode("show_in_dock")}
            className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
              dockDisplayMode === "show_in_dock"
                ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            }`}
          >
            Показать
          </button>
          <button
            onClick={() => void handleDockDisplayMode("menu_bar_only")}
            className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
              dockDisplayMode === "menu_bar_only"
                ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            }`}
          >
            Только меню
          </button>
        </div>
      )}

      <div className="rt-foot">
        <button onClick={() => void invokeBackend("open_main_window")}>Открыть RITWICH</button>
        <button onClick={() => void invokeBackend("quit_app")}>Выйти</button>
      </div>
    </div>
  );
}

export default TrayMenu;
