import { networkFailure, quotaRetries } from "../lib/usageRecovery";
import { useEffect, useMemo, useState } from "react";
import type { AccountInfo } from "../types";
import { calendar, type Daily, type Mode } from "../lib/activity";
import { fetchAccountStats } from "../lib/accountStats";
import { Glyph } from "./Glyph";

const months = "янв фев мар апр май июн июл авг сен окт ноя дек".split(" ");
const fmt = new Intl.NumberFormat("ru-RU", { notation: "compact", maximumFractionDigits: 1 });
const number = (n: number | null) => n === null ? "—" : fmt.format(n);
const dateLabel = (iso: string) => Number(iso.slice(8)) + " " + months[Number(iso.slice(5,7)) - 1];

export function TokenMap({ accounts, masked }: { accounts: AccountInfo[]; masked: Set<string> }) {
  const profiles = accounts.filter(a => a.auth_mode === "chat_g_p_t");
  const key = JSON.stringify(profiles.map(a => a.id).sort());
  const [data, setData] = useState(new Map<string, Daily[]>());
  const [unreachable, setUnreachable] = useState(0);
  const [busy, setBusy] = useState(true);
  const [refresh, reload] = useState(0);
  const [mode, setMode] = useState<Mode>("day");
  const [yearChoice, setYear] = useState<number>();
  const [pin, setPin] = useState<number>();
  const [hover, setHover] = useState<number>();

  useEffect(() => {
    const queue: string[] = JSON.parse(key);
    let stopped = false;
    setUnreachable(0);
    const failed = new Set<string>();
    const retries = quotaRetries((fn, ms) => {
      const timer = window.setTimeout(fn, ms);
      return () => window.clearTimeout(timer);
    });
    let count = 0;
    function pump() {
      while (!stopped && count < 2 && queue.length) {
        const id = queue.shift()!;
        count++;
        void fetchAccountStats(id).then(stats => {
          if (stopped) return;
          if (!stats.available) throw new Error(stats.error ?? "Unavailable");
          failed.delete(id);
          setUnreachable(failed.size);
          retries.clear(id);
          setData(prev => new Map(prev).set(id, stats.daily));
        }).catch(error => {
          if (stopped || !networkFailure(error)) return;
          failed.add(id);
          setUnreachable(failed.size);
          retries.failed(id, () => { failed.delete(id); queue.push(id); pump(); });
        }).finally(() => {
          count--;
          if (!stopped) pump();
        });
      }
      if (!stopped) setBusy(count > 0);
    }
    const online = () => {
      for (const id of failed) { retries.clear(id); queue.push(id); }
      failed.clear();
      pump();
    };
    setData(prev => new Map([...prev].filter(([id]) => queue.includes(id))));
    window.addEventListener("online", online);
    pump();
    const timer = window.setInterval(() => {
      if (!document.hidden) reload(n => n + 1);
    }, 600000);
    return () => {
      stopped = true;
      retries.stop();
      window.removeEventListener("online", online);
      clearInterval(timer);
    };
  }, [key, refresh]);

  const today = new Date().toLocaleDateString("sv-SE");
  const current = Number(today.slice(0,4));
  const order = JSON.stringify(profiles.map(a => a.id));
  const sources = useMemo(() => (JSON.parse(order) as string[]).map(id => data.get(id) ?? []), [order, data]);
  const years = [...new Set([current, ...sources.flat().map(d => Number(d.date.slice(0,4)))])].sort((a,b) => b-a);
  const year = yearChoice && years.includes(yearChoice) ? yearChoice : current;
  const { cells, dates, columns, offset } = useMemo(() =>
    calendar(year, today, sources, mode), [year, today, sources, mode]);
  if (!profiles.length) return null;
  const max = Math.max(1, ...cells.map(c => c.total ?? 0));
  const last = cells.reduce((n,c,i) => c.total === null ? n : i, 0);
  const selected = cells[pin ?? hover ?? last] ?? cells[last];
  const missing = sources.filter(rows => !rows.length).length;
  function reset() { setPin(undefined); setHover(undefined); }
  return <section className="rw-section rw-map">
    <h2>Активность токенов</h2>
    <div className="rw-map-body">
      <div className="rw-map-row">
        <strong>Все аккаунты · {profiles.length}</strong>
        <div className="flex items-center gap-2">
          <select aria-label="Группировка" value={mode} onChange={e => { setMode(e.target.value as Mode); reset(); }}>
            <option value="day">По дням</option><option value="week">По неделям</option>
            <option value="running">Нарастающим итогом</option>
          </select>
          <select aria-label="Год" value={year} onChange={e => { setYear(Number(e.target.value)); reset(); }}>
            {years.map(y => <option key={y}>{y}</option>)}
          </select>
          <button title="Обновить статистику" aria-label="Обновить статистику" disabled={busy} onClick={() => reload(n => n+1)}><Glyph name="refresh" /></button>
        </div>
      </div>
      <div className="rw-months">
        {months.map((month,i) => {
          const index = dates.findIndex(d => Number(d.slice(5,7)) === i+1);
          return <span key={month} style={{left: (100*Math.floor((index+offset)/7)/columns)+"%"}}>{month}</span>;
        })}
      </div>
      <div className="rw-days" style={{gridTemplateColumns: "repeat("+columns+",1fr)"}} onMouseLeave={() => setHover(undefined)}>
        {dates.map((date,i) => {
          const period = cells[i];
          const n = period?.total;
          const level = n == null ? -1 : n === 0 ? 0 : Math.ceil(5*Math.sqrt(n/max));
          return <button key={date} data-level={level} disabled={!period}
            style={{gridColumn: Math.floor((i+offset)/7)+1, gridRow: 1+(i+offset)%7}}
            aria-label={dateLabel(date)+" · "+(n == null ? "нет данных" : n.toLocaleString("ru-RU")+" токенов")}
            aria-pressed={!!period && period === selected}
            tabIndex={i === (pin ?? last) ? 0 : -1}
            onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(undefined)}
            onClick={() => setPin(pin !== undefined && period === selected ? undefined : i)}
            onKeyDown={e => {
              if (e.key === "Escape") reset();
              const delta = ({ArrowDown:1,ArrowUp:-1,ArrowRight:7,ArrowLeft:-7} as Record<string,number>)[e.key];
              if (delta) {
                e.preventDefault();
                setPin(undefined);
                (e.currentTarget.parentElement?.children[i+delta] as HTMLButtonElement | undefined)?.focus();
              }
            }} />;
        })}
      </div>
      <div className="rw-map-row rw-legend" title="Контур — нет данных. Суммы учитывают только доступные даты и аккаунты.">
        <span>{busy ? "Загружаем…" : unreachable ? "Ожидание подключения · "+unreachable+" из "+profiles.length : missing ? "Нет данных · "+missing+" из "+profiles.length : pin === undefined ? "Наведи на день или нажми, чтобы закрепить" : "Выбранный период закреплён"}</span>
        <span className="flex items-center gap-1">Меньше {[0,1,2,3,4,5].map(i => <i key={i} data-level={i}/>)} Больше</span>
      </div>
      {selected && <div className="rw-breakdown">
        <div className="rw-map-row">
          <strong>{dateLabel(selected.start)}{selected.start !== selected.end && " — "+dateLabel(selected.end)}</strong>
          {pin !== undefined && <button onClick={reset}>Открепить</button>}
          <strong title={selected.total?.toLocaleString("ru-RU")}>{selected.total === null ? busy ? "Загружаем…" : "Нет данных" : number(selected.total)+" токенов"}</strong>
        </div>
        <div className="rw-splits">
          {profiles.map((a,i) => <div key={a.id}>
            <span className="truncate">{masked.has(a.id) ? "Аккаунт "+(i+1) : a.name}</span>
            <span className="rw-share"><i style={{width: 100*(selected.values[i] ?? 0)/(selected.total || 1)+"%"}} /></span>
            <span title={selected.values[i]?.toLocaleString("ru-RU")}>{number(selected.values[i])}</span>
          </div>)}
        </div>
      </div>}
    </div>
  </section>;
}
