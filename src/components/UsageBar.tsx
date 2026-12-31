import {memo, useLayoutEffect, useRef, useState} from "react";
import {meterDots} from "../lib/meterDots";
import type { UsageInfo } from "../types";
import { formatUsageError } from "../lib/usageError";

interface UsageBarProps {
  usage?: UsageInfo;
  loading?: boolean;
}

export function formatResetTime(resetAt: number | null | undefined): string {
  if (!resetAt) return "";
  const now = Math.floor(Date.now() / 1000);
  const diff = resetAt - now;
  if (diff <= 0) return "now";
  if (diff < 60) return `${diff} с`;
  if (diff < 3600) return `${Math.floor(diff / 60)} мин`;
  if (diff < 86_400) {
    return `${Math.floor(diff / 3600)} ч ${Math.floor((diff % 3600) / 60)} мин`;
  }
  return `${Math.floor(diff / 86_400)} д ${Math.floor((diff % 86_400) / 3600)} ч`;
}

export function formatExactResetTime(resetAt: number | null | undefined): string {
  if (!resetAt) return "";

  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  }).format(resetAt * 1000);
}

export function formatWindowDuration(minutes: number | null | undefined): string {
  if (!minutes) return "";
  if (minutes === 300) return "5 часов";
  if (minutes === 10080) return "Неделя";
  if (minutes === 43200) return "30 дней";
  if (minutes % 1440 === 0) return `${minutes / 1440} д`;
  if (minutes % 60 === 0) return `${minutes / 60} ч`;
  return `${minutes} мин`;
}

const DotGrid = memo(function DotGrid({value}:{value:number}) {
  const ref=useRef<SVGSVGElement>(null);
  const [size,setSize]=useState({width:0,height:0});
  useLayoutEffect(()=>{
    const svg=ref.current!;
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect;
      setSize({width,height});
    });
    observer.observe(svg);
    return ()=>observer.disconnect();
  },[]);
  const {count,filled,radius}=meterDots(size.width,size.height,value);
  return (
    <svg ref={ref} className="rw-dots" aria-hidden="true" width="100%" height="100%">
      {Array.from({length:count},(_,i)=>
        <circle key={i} cx={((2*Math.floor(i/2)+1)*100/count)+"%"} cy={i%2?"75%":"25%"}
          r={radius} fill={i<filled?"var(--meter)":"var(--track)"}/>
      )}
    </svg>
  );
});

export function QuotaMeter({ value, label }: { value: number; label: string }) {
  const percent=Number.isFinite(value)?Math.min(100,Math.max(0,value)):0;
  return (
    <span className="rw-meter" role="meter" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span className="rw-meter-line" style={{ width: percent+"%" }} />
      <DotGrid value={percent}/>
    </span>
  );
}

function RateLimitBar({
  label,
  explicitLabel,
  usedPercent,
  windowMinutes,
  resetsAt,
}: {
  label: string;
  explicitLabel?: string;
  usedPercent: number;
  windowMinutes?: number | null;
  resetsAt?: number | null;
}) {
  const remaining = Math.min(100, Math.max(0, 100 - usedPercent));
  const name = explicitLabel ?? (formatWindowDuration(windowMinutes) || label);
  const reset = formatResetTime(resetsAt);
  return (
    <div className="rw-limit" title={formatExactResetTime(resetsAt)}>
      <span>{name}</span>
      <QuotaMeter value={remaining} label={`Осталось · ${name}`} />
      <span className="rw-balance"><span>{remaining.toFixed(0)}%</span>{reset && <span className="rw-meta"> · {reset === "now" ? "сброс сейчас" : `сброс через ${reset}`}</span>}</span>
    </div>
  );
}

export function UsageBar({
  usage,
  loading,
}: UsageBarProps) {
  if (loading && !usage) {
    return (
      <div className="space-y-2">
        <div className="text-xs text-gray-400 dark:text-gray-500 italic animate-pulse">
          Загрузка лимитов…
        </div>
        <div className="h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden animate-pulse">
          <div className="h-full w-2/3 bg-gray-200 dark:bg-gray-700"></div>
        </div>
      </div>
    );
  }

  if (!usage) {
    return (
      <div className="text-xs text-gray-400 dark:text-gray-500 italic py-1 animate-pulse">
        Загрузка лимитов…
      </div>
    );
  }

  if (usage.error) {
    const { title, message } = formatUsageError(usage.error);
    return (
      <div className="py-1 text-xs text-gray-500 dark:text-gray-400" role="status">
        <div className="font-medium text-gray-700 dark:text-gray-300">{title}</div>
        <div>{message}</div>
      </div>
    );
  }

  const multiWindows = usage.windows && usage.windows.length > 0 ? usage.windows : null;
  const hasPrimary = usage.primary_used_percent !== null && usage.primary_used_percent !== undefined;
  const hasSecondary = usage.secondary_used_percent !== null && usage.secondary_used_percent !== undefined;

  if (!multiWindows && !hasPrimary && !hasSecondary) {
    return (
      <div className="text-xs text-gray-400 dark:text-gray-500 italic py-1">
        Нет данных о лимитах
      </div>
    );
  }

  return (
    <div className="rw-limits">
      {multiWindows ? (
        multiWindows.map((win) => (
          <RateLimitBar
            key={win.id}
            label={win.label}
            explicitLabel={win.label}
            usedPercent={win.used_percent}
            windowMinutes={win.window_minutes}
            resetsAt={win.resets_at}
          />
        ))
      ) : (
        <>
          {hasPrimary && (
            <RateLimitBar
              label="5 часов"
              usedPercent={usage.primary_used_percent!}
              windowMinutes={usage.primary_window_minutes}
              resetsAt={usage.primary_resets_at}
            />
          )}
          {hasSecondary && (
            <RateLimitBar
              label="Неделя"
              usedPercent={usage.secondary_used_percent!}
              windowMinutes={usage.secondary_window_minutes}
              resetsAt={usage.secondary_resets_at}
            />
          )}
        </>
      )}
      {usage.credits_balance && (
        <div className="text-xs text-gray-500 dark:text-gray-400">
          Кредиты {usage.credits_balance}
        </div>
      )}
    </div>
  );
}
