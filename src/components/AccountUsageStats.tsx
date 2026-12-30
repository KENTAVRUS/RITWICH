import { Glyph } from "./Glyph";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AccountDailyUsage,
  AccountTopInvocation,
  AccountUsageStats as AccountUsageStatsInfo,
  UsageInfo,
} from "../types";
import { fetchAccountStats } from "../lib/accountStats";

interface AccountUsageStatsProps {
  accountId: string;
  enabled: boolean;
  open: boolean;
  usage?: UsageInfo;
  usageLoading?: boolean;
}

function emptyStats(accountId: string, error: string): AccountUsageStatsInfo {
  return {
    account_id: accountId,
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
    error,
  };
}

function formatTokens(tokens: number | null | undefined): string {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens)) return "--";
  return new Intl.NumberFormat("ru-RU", {
    notation: "compact", maximumFractionDigits: 1,
  }).format(tokens);
}

function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "--";
  return new Intl.NumberFormat().format(value);
}

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "--";
  return `${Math.round(value)}%`;
}

function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "--";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

function formatDateLabel(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("ru-RU", { month: "short", day: "numeric" }).format(parsed);
}

function formatGeneratedAt(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return "только что";
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)} мин назад`;
  if (diff < 24 * 60 * 60_000) return `${Math.floor(diff / (60 * 60_000))} ч назад`;
  return new Intl.DateTimeFormat("ru-RU", { month: "short", day: "numeric" }).format(date);
}

function dayKey(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() - offset);
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sumDays(daily: AccountDailyUsage[], days: number): number {
  const keys = new Set(Array.from({ length: days }, (_, index) => dayKey(index)));
  return daily.reduce((total, day) => (keys.has(day.date) ? total + day.tokens : total), 0);
}

type ActivityRange = 30 | 90 | 180 | "all";

const ACTIVITY_RANGE_OPTIONS: { value: ActivityRange; label: string }[] = [
  { value: 30, label: "30 дней" },
  { value: 90, label: "3 месяца" },
  { value: 180, label: "6 месяцев" },
  { value: "all", label: "Всё время" },
];

function recentDailyBars(daily: AccountDailyUsage[], range: ActivityRange): AccountDailyUsage[] {
  if (range === "all") {
    return [...daily].sort((a, b) => a.date.localeCompare(b.date));
  }

  const byDate = new Map(daily.map((day) => [day.date, day.tokens]));
  return Array.from({ length: range }, (_, index) => {
    const date = dayKey(range - index - 1);
    return { date, tokens: byDate.get(date) ?? 0 };
  });
}

function StatTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rw-stat min-w-0">
      <div className="truncate text-[11px] font-medium text-gray-500 dark:text-gray-400">
        {label}
      </div>
      <div className="mt-1 truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
        {value}
      </div>
      {sub && (
        <div className="mt-0.5 truncate text-[11px] text-gray-500 dark:text-gray-400">
          {sub}
        </div>
      )}
    </div>
  );
}

function TokenActivity({ daily }: { daily: AccountDailyUsage[] }) {
  const [range, setRange] = useState<ActivityRange>(30);
  const [position, setPosition] = useState<number | null>(null);
  const days = useMemo(() => recentDailyBars(daily, range), [daily, range]);
  const peak = days.reduce((max, day) => Math.max(max, day.tokens), 0);
  const x = (index: number) => days.length === 1 ? 50 : index * 100 / (days.length - 1);
  const y = (tokens: number) => 96 - 92 * tokens / (peak || 1);
  const index = Math.min(position ?? 0, days.length - 1);
  const selected = position !== null ? days[index] : null;
  const ticks = Math.min(5, days.length);

  return (
    <div className="rw-activity">
      <div className="flex items-center justify-between">
        <h4>Расход токенов</h4>
        <select aria-label="Период статистики" value={range}
          onChange={({ target }) => {
            setPosition(null);
            setRange(target.value === "all" ? "all" : Number(target.value) as ActivityRange);
          }}>
          {ACTIVITY_RANGE_OPTIONS.map(({value, label}) =>
            <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {!peak ? <p className="rw-meta py-5 text-center">Нет активности за этот период</p> :
        <div className="rw-chart">
          <div className="rw-axis">{[peak, peak / 2, 0].map(n =>
            <span key={n}>{formatTokens(Math.round(n))}</span>)}</div>
          <div className="rw-plot" role="slider" tabIndex={0} aria-label="Расход по дням"
            aria-valuemin={1} aria-valuemax={days.length} aria-valuenow={index + 1}
            aria-valuetext={`${formatDateLabel(days[index].date)} · ${formatNumber(days[index].tokens)}`}
            onPointerMove={event => {
              const box = event.currentTarget.getBoundingClientRect();
              setPosition(Math.max(0, Math.round((event.clientX - box.left) / box.width * (days.length - 1))));
            }}
            onPointerLeave={() => setPosition(null)}
            onBlur={() => setPosition(null)}
            onFocus={() => setPosition(days.length - 1)}
            onKeyDown={event => {
              const next: Record<string, number> = {
                ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1,
                ArrowUp: index + 1, Home: 0, End: days.length - 1,
              };
              if (Object.prototype.hasOwnProperty.call(next, event.key)) {
                event.preventDefault();
                setPosition(Math.max(0, Math.min(next[event.key], days.length - 1)));
              }
            }}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {[4, 50, 96].map(row => <line key={row} x1="0" x2="100" y1={row} y2={row}
                vectorEffect="non-scaling-stroke" stroke="var(--line)" strokeDasharray="3 4" />)}
              <polyline fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke"
                points={days.map((day, i) => `${x(i)},${y(day.tokens)}`).join(" ")} />
            </svg>
            {days.map((day, i) => (days.length <= 31 || (selected && i === index)) &&
              <i key={day.date} style={{left: x(i) + "%", top: y(day.tokens) + "%"}} />)}
            {selected && <output style={{left: x(index) + "%", transform: `translateX(-${x(index)}%)`}}>
              {formatDateLabel(selected.date)} · {formatNumber(selected.tokens)}
            </output>}
          </div>
          <div className="rw-dates">
            {Array.from({length: ticks}, (_, i) =>
              <span key={i}>{formatDateLabel(days[Math.round(i * (days.length - 1) / Math.max(1, ticks - 1))].date)}</span>)}
          </div>
        </div>}
    </div>
  );
}

function DetailPanel({
  activity,
  thirtyDayTokens,
  summary,
  topInvocations,
}: {
  activity: AccountUsageStatsInfo["activity"];
  thirtyDayTokens: number | null;
  summary: AccountUsageStatsInfo["summary"];
  topInvocations: AccountTopInvocation[];
}) {
  const hasActivity =
    activity.fast_mode_percent !== null ||
    activity.reasoning_effort !== null ||
    activity.skills_explored !== null ||
    activity.total_threads !== null;
  const [open, setOpen] = useState(false);

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-lg border border-gray-200 bg-gray-50 transition-colors dark:border-gray-800 dark:bg-gray-950/50"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-2 text-[12px] font-semibold text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-900">
        Подробнее
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white text-gray-500 transition-colors dark:bg-gray-900 dark:text-gray-400">
          <svg
            className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
        </span>
      </summary>
      <div className="grid gap-3 border-t border-gray-200 p-3 dark:border-gray-800 sm:grid-cols-2">
        <div className="grid grid-cols-3 gap-2 sm:col-span-2">
          <StatTile label="За 30 дней" value={formatTokens(thirtyDayTokens)} />
          <StatTile label="Дольше всего" value={formatDuration(summary.longest_task_seconds)} />
          <StatTile label="Рекорд серии" value={`${formatNumber(summary.longest_streak_days)} дн.`} />
        </div>

        {hasActivity && (
          <div className="space-y-1.5">
            <div className="mb-1 text-[11px] font-semibold text-gray-600 dark:text-gray-300">
              Активность
            </div>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-gray-500 dark:text-gray-400">Быстрый режим</span>
              <span className="text-gray-800 dark:text-gray-100">{formatPercent(activity.fast_mode_percent)}</span>
            </div>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-gray-500 dark:text-gray-400">Рассуждение</span>
              <span className="text-gray-800 dark:text-gray-100">
                {activity.reasoning_effort ?? "--"}
                {activity.reasoning_effort_percent !== null && ` · ${formatPercent(activity.reasoning_effort_percent)}`}
              </span>
            </div>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-gray-500 dark:text-gray-400">Навыки</span>
              <span className="text-gray-800 dark:text-gray-100">{formatNumber(activity.skills_explored)}</span>
            </div>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-gray-500 dark:text-gray-400">Диалоги</span>
              <span className="text-gray-800 dark:text-gray-100">{formatNumber(activity.total_threads)}</span>
            </div>
          </div>
        )}

        {topInvocations.length > 0 && (
          <div className="space-y-1.5">
            <div className="mb-1 text-[11px] font-semibold text-gray-600 dark:text-gray-300">
              Частые плагины
            </div>
            {topInvocations.slice(0, 5).map((invocation) => (
              <InvocationRow
                key={`${invocation.kind}-${invocation.display_name}-${invocation.usage_count}`}
                invocation={invocation}
              />
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

function InvocationRow({ invocation }: { invocation: AccountTopInvocation }) {
  const prefix = invocation.kind === "plugin" ? "@" : "$";
  return (
    <div className="flex items-center justify-between gap-2 text-[11px]">
      <span className="min-w-0 truncate text-gray-700 dark:text-gray-200">
        {prefix}{invocation.display_name}
      </span>
      <span className="shrink-0 text-gray-500 dark:text-gray-400">
        {formatNumber(invocation.usage_count)} запусков
      </span>
    </div>
  );
}

export function AccountUsageStats({
  accountId,
  enabled,
  open,
  usage,
  usageLoading = false,
}: AccountUsageStatsProps) {
  const [stats, setStats] = useState<AccountUsageStatsInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const requestSeq = useRef(0);
  const backgroundInFlight = useRef(false);
  const lastObservedUsage = useRef<UsageInfo | undefined>(usage);

  const loadStats = useCallback(async (background = false) => {
    if (background && backgroundInFlight.current) return;
    const requestId = ++requestSeq.current;

    if (!enabled) {
      if (background) return;
      const next = emptyStats(accountId, "Статистика доступна только для аккаунтов ChatGPT.");
      setStats(next);
      setLoading(false);
      return;
    }

    if (background) {
      backgroundInFlight.current = true;
    } else {
      setLoading(true);
    }
    try {
      const next = await fetchAccountStats(accountId);
      if (requestId !== requestSeq.current) return;
      if (background && (!next.available || next.error)) return;
      setStats(next);
    } catch (err) {
      if (background || requestId !== requestSeq.current) return;
      const next = emptyStats(accountId, err instanceof Error ? err.message : String(err));
      setStats(next);
    } finally {
      if (background) {
        backgroundInFlight.current = false;
      } else if (requestId === requestSeq.current) {
        setLoading(false);
      }
    }
  }, [accountId, enabled]);

  useEffect(() => {
    requestSeq.current += 1;
    // A new account must not inherit the previous request or its result.
    lastObservedUsage.current = undefined;
    backgroundInFlight.current = false;
    setStats(null);
    setLoading(false);
  }, [accountId, enabled]);

  const currentStats = stats?.account_id === accountId ? stats : null;
  const pending = enabled && !currentStats;
  useEffect(() => {
    if (!enabled || !open || loading) return;
    if (!currentStats) {
      lastObservedUsage.current = usage;
      void loadStats();
      return;
    }
    if (usageLoading || !usage || usage.error) return;
    if (usage === lastObservedUsage.current) return;
    lastObservedUsage.current = usage;
    void loadStats(true);
  }, [enabled, loadStats, open, usage, usageLoading, loading, currentStats]);
  const generatedAt = currentStats ? formatGeneratedAt(currentStats.generated_at) : "";
  const todayTokens = currentStats ? sumDays(currentStats.daily, 1) : null;
  const sevenDayTokens = currentStats ? sumDays(currentStats.daily, 7) : null;
  const thirtyDayTokens = currentStats ? sumDays(currentStats.daily, 30) : null;

  if (!open) return null;

  return (
    <div className="rw-stats mt-4 border-t border-gray-200 pt-3 dark:border-gray-800">
      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="truncate text-[11px] text-gray-500 dark:text-gray-400">
            {currentStats?.stats_as_of ? `Статистика на ${currentStats.stats_as_of}` : currentStats?.source ?? "Расход токенов"}
            {generatedAt && ` · обновлено ${generatedAt}`}
          </p>
          <button
            onClick={() => void loadStats()}
            disabled={pending || loading || !enabled}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600 transition-colors hover:bg-gray-200 disabled:opacity-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
            title="Обновить статистику"
          >
            <span className={loading ? "inline-block animate-spin" : ""}><Glyph name="refresh" /></span>
          </button>
        </div>

        {pending || (loading && !currentStats?.available) ? (
          <div role="status" className="rw-meta rounded-lg border border-dashed border-gray-200 px-3 py-3 text-xs dark:border-gray-800">
            Загружаем статистику…
          </div>
        ) : currentStats?.available ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <StatTile label="Всего" value={formatTokens(currentStats.summary.lifetime_tokens)} />
              <StatTile label="Сегодня" value={formatTokens(todayTokens)} />
              <StatTile label="За неделю" value={formatTokens(sevenDayTokens)} />
              <StatTile label="Серия" value={`${formatNumber(currentStats.summary.current_streak_days)} дн.`} />
              <StatTile label="Пик" value={formatTokens(currentStats.summary.peak_daily_tokens)} />
            </div>

            <TokenActivity daily={currentStats.daily} />

            <DetailPanel
              activity={currentStats.activity}
              thirtyDayTokens={thirtyDayTokens}
              summary={currentStats.summary}
              topInvocations={currentStats.top_invocations}
            />
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-gray-200 px-3 py-3 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
            {enabled ? currentStats?.error || "Нет данных о расходе токенов." : "Статистика доступна только для аккаунтов ChatGPT."}
          </div>
        )}
      </div>
    </div>
  );
}
