export type Daily = { date: string; tokens: number };
export type Mode = "day" | "week" | "running";
export type Period = { start: string; end: string; values: (number | null)[]; total: number | null };

export function calendar(year: number, today: string, profiles: Daily[][], mode: Mode) {
  const first = Date.UTC(year, 0, 1);
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const length = (Date.UTC(year + 1, 0, 1) - first) / 86400000;
  const dates = Array.from({ length }, (_, i) =>
    new Date(first + i * 86400000).toISOString().slice(0, 10));
  const sources = profiles.map(rows => new Map(rows.map(row => [row.date, row.tokens])));
  const cells: Period[] = [];
  let start = dates[0];
  let values = sources.map((): number | null => null);
  for (const [i, date] of dates.entries()) {
    if (date > today) break;
    if (mode === "day" || (mode === "week" && (offset + i) % 7 === 0)) {
      start = date;
      values = sources.map(() => null);
    }
    sources.forEach((source, j) => {
      const n = source.get(date);
      if (n != null && Number.isFinite(n) && n >= 0) values[j] = (values[j] ?? 0) + n;
    });
    const total = values.every(n => n === null) ? null : values.reduce<number>((s,n) => s + (n ?? 0), 0);
    const period = {start, end: date, values: [...values], total};
    if (mode === "week") cells.fill(period, Math.max(0, i - (offset + i) % 7));
    cells.push(period);
  }
  return { offset, dates, cells, columns: Math.ceil((offset + length) / 7) };
}
