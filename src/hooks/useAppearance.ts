import { useCallback, useEffect, useState } from "react";

const choices = {
  "ritwich-outline": ["inset", "cards", "sections"],
  "ritwich-meter": ["dots", "line"],
};

function usePreference(key: keyof typeof choices) {
  const read = useCallback(() => {
    try {
      const stored = localStorage.getItem(key);
      if (stored && choices[key].includes(stored)) return stored;
    } catch { /* Storage may be disabled. */ }
    return choices[key][0];
  }, [key]);
  const [value, setValue] = useState(read);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setValue(read());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key, read]);
  const reload = useCallback(() => setValue(read()), [read]);
  return [value, (next: string) => {
    if (!choices[key].includes(next)) return;
    setValue(next);
    try { localStorage.setItem(key, next); } catch { /* Use for this session. */ }
  }, reload] as const;
}

export function useAppearance() {
  const [outline, setOutline, reloadOutline] = usePreference("ritwich-outline");
  const [meterStyle, setMeterStyle, reloadMeter] = usePreference("ritwich-meter");
  const reloadAppearance = useCallback(() => {
    reloadOutline();
    reloadMeter();
  }, [reloadOutline, reloadMeter]);
  return { outline, setOutline, meterStyle, setMeterStyle, reloadAppearance };
}
