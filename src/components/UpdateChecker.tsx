import { useCallback, useEffect, useRef, useState } from "react";
import { isTauriRuntime, openExternalUrl } from "../lib/platform";
import { latestRelease } from "../lib/releases";
import { Glyph } from "./Glyph";

export const CHECK_FOR_UPDATES_EVENT = "ritwich:check-for-updates";
type Notice = { title: string; detail: string; url?: string };

export function UpdateChecker() {
  const [notice, show] = useState<Notice | null>(null);
  const busy = useRef(false);
  const manual = useRef(false);
  const check = useCallback(async (requested = false) => {
    if (requested) {
      manual.current = true;
      show({ title: "Проверяем обновления…", detail: "RITWICH · GitHub Releases" });
    }
    if (busy.current) return;
    busy.current = true;
    try {
      const current = await (await import("@tauri-apps/api/app")).getVersion();
      const release = await latestRelease(current);
      if (release) {
        show({ title: "Доступен RITWICH " + release.version,
          detail: "Сейчас установлена версия " + current, url: release.url });
      } else if (manual.current) {
        show({ title: "У вас последняя версия", detail: "RITWICH " + current });
      }
    } catch (error) {
      if (manual.current) show({ title: "Не удалось проверить обновления",
        detail: error instanceof Error && error.message === "404"
          ? "Публичный релиз пока недоступен." : "Проверьте соединение и повторите позже." });
    } finally {
      busy.current = false;
      manual.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const run = () => void check(true);
    window.addEventListener(CHECK_FOR_UPDATES_EVENT, run);
    void check();
    const timer = window.setInterval(() => void check(), 6 * 3600_000);
    return () => {
      clearInterval(timer);
      window.removeEventListener(CHECK_FOR_UPDATES_EVENT, run);
    };
  }, [check]);

  if (!notice) return null;
  const url = notice.url;
  return (
    <aside className="rw-update" role="status">
      <img src="/RITWICH.svg" width="30" height="30" alt="" />
      <div className="flex-1"><strong>{notice.title}</strong>
        <div className="rw-meta">{notice.detail}</div>
      </div>
      {url ? <>
        <button onClick={() => show(null)}>Позже</button>
        <button className="rw-release" onClick={() => void openExternalUrl(url).catch(() =>
          show({ ...notice, detail: "Не удалось открыть браузер. Повторите попытку." })
        )}>Открыть релиз ↗</button>
      </> : <button aria-label="Закрыть" onClick={() => { manual.current = false; show(null); }}>
        <Glyph name="close" />
      </button>}
    </aside>
  );
}
