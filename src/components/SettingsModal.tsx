import { TrainingOptions } from "./TrainingDialog";
import { QuotaMeter } from "./UsageBar";
import { useCallback, useEffect, useRef, useState } from "react";
import { KEEP_MINIMIZED_STORAGE_KEY, readKeepMinimized, type DesktopReopenPreference } from "../lib/desktopReopen";
import type { CodexClosePreference } from "../lib/codexClosePreference";
import type { useCodexClosePreference } from "../hooks/useCodexClosePreference";
import type { useDesktopReopen } from "../hooks/useDesktopReopen";
import { CHECK_FOR_UPDATES_EVENT } from "./UpdateChecker";
import { invokeBackend, isTauriRuntime } from "../lib/platform";
type TrayTitle = { limits: "auto" | "session" | "week" | "both" };
import type { DockDisplayMode } from "../types";

type TrayDisplayMode = "icon_and_session" | "active_usage_text" | "hidden";
interface DisplaySettings {
  tray_display_mode: TrayDisplayMode;
  dock_display_mode: DockDisplayMode | null;
  tray_title: TrayTitle | null;
}

interface CloseChoices {
  close: ReturnType<typeof useCodexClosePreference>;
  reopen: ReturnType<typeof useDesktopReopen>;
}

const SELECT_CLASS_NAME = "w-full rounded-lg border px-3 py-2 text-sm disabled:opacity-50";

function SectionHeading({ children }: { children: string }) {
  return (
    <h3 className="border-t border-gray-100 pt-4 text-base font-semibold text-gray-900 first:border-t-0 first:pt-0 dark:border-gray-800 dark:text-gray-100">
      {children}
    </h3>
  );
}

/** How an app is closed, and whether it opens again if there is a choice. */
function CloseSettings({ appName, choices, savePreference, reopenHint }: {
  appName: string;
  choices: Pick<CloseChoices, "close"> & Partial<CloseChoices>;
  savePreference: (save: () => void) => void;
  reopenHint?: string;
}) {
  const { close, reopen } = choices;
  const closeId = `${appName.toLowerCase()}-close-preference`;
  const reopenId = `${appName.toLowerCase()}-reopen-preference`;
  return (
    <>
      <label htmlFor={closeId} className="block text-sm font-medium text-gray-900 dark:text-gray-100">
        Способ закрытия {appName}
      </label>
      <select id={closeId} value={close.preference} onChange={(event) => savePreference(() => close.savePreference((event.target.value || null) as CodexClosePreference | null))} className={SELECT_CLASS_NAME}>
        <option value="ask">Спрашивать каждый раз</option>
        <option value="graceful">Обычное закрытие</option>
        <option value="force">Принудительное закрытие</option>
      </select>
      {close.preference!=="graceful" && <p className="rw-meta">
        При принудительном закрытии можно потерять несохранённые данные.
      </p>}
      {reopen && <>
      <label htmlFor={reopenId} className="block text-sm font-medium text-gray-900 dark:text-gray-100">
        Снова открыть {appName} после закрытия
      </label>
      <select id={reopenId} value={reopen.preference} onChange={(event) => savePreference(() => reopen.savePreference((event.target.value || null) as DesktopReopenPreference | null))} className={SELECT_CLASS_NAME}>
        <option value="ask">Спрашивать каждый раз</option>
        <option value="always">Открывать снова</option>
        <option value="never">Оставлять закрытым</option>
      </select>
      <p className="text-sm text-gray-500 dark:text-gray-400">{reopenHint}</p>
      </>}
    </>
  );
}

interface SettingsModalProps {
  trainingHidden: boolean;
  trainingSaveError: boolean;
  onTrainingHiddenChange: (hidden: boolean) => void;
  onStartTraining: () => void;
  outline: string;
  onOutlineChange: (value: string) => void;
  meterStyle: string;
  live: boolean;
  warnLive: boolean;
  onWarnLiveChange: (value: boolean) => void;
  restoreChat: boolean;
  onRestoreChatChange: (value: boolean) => void;
  onLiveChange: (value: boolean) => void;
  onMeterChange: (value: string) => void;
  /** Its settings are shown below the general ones. */
  codex: CloseChoices;
  savePreference: (save: () => void) => void;
  autoResumeSessions: boolean;
  onAutoResumeSessionsChange: (value: boolean) => void;
  autoStrategy: string;
  openAutoSettings: () => void;
  autoSwitchEnabled: boolean;
  onAutoSwitchEnabledChange: (value: boolean) => void;
  onClose: () => void;
}

export function SettingsModal({
  trainingHidden, trainingSaveError, onTrainingHiddenChange, onStartTraining,
  outline, onOutlineChange, meterStyle, onMeterChange, live, onLiveChange, warnLive, onWarnLiveChange, restoreChat, onRestoreChatChange,
  codex,
  savePreference,
  autoResumeSessions,
  onAutoResumeSessionsChange,
  autoStrategy, openAutoSettings, autoSwitchEnabled,
  onAutoSwitchEnabledChange,
  onClose,
}: SettingsModalProps) {
  const [displaySettings, setDisplaySettings] = useState<DisplaySettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keepMinimized, setKeepMinimized] = useState(readKeepMinimized);
  const [minimizedError, setMinimizedError] = useState(false);
  const requestId = useRef(0);
  const desktop = isTauriRuntime();

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void import("@tauri-apps/api/app")
      .then(({ getVersion }) => getVersion())
      .then((version) => { if (active) setAppVersion(version); })
      .catch((err) => console.error("Failed to read app version:", err));
    return () => { active = false; };
  }, [desktop]);

  const saveKeepMinimized = (enabled: boolean) => {
    try {
      window.localStorage.setItem(KEEP_MINIMIZED_STORAGE_KEY, String(enabled));
      setKeepMinimized(enabled);
      setMinimizedError(false);
    } catch {
      setMinimizedError(true);
    }
  };

  const handleCheckForUpdates = () => {
    window.dispatchEvent(new Event(CHECK_FOR_UPDATES_EVENT));
    onClose();
  };

  const loadDisplaySettings = useCallback(async () => {
    const currentRequest = ++requestId.current;
    try {
      const settings = await invokeBackend<DisplaySettings>("get_display_settings");
      if (currentRequest === requestId.current) {
        setDisplaySettings(settings);
        setError(null);
      }
    } catch (err) {
      if (currentRequest === requestId.current) setError(String(err));
    }
  }, []);

  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const stop = await listen("app-settings-changed", () => {
        void loadDisplaySettings();
      });
      if (disposed) stop();
      else {
        unlisten = stop;
        void loadDisplaySettings();
      }
    }).catch((err) => {
      if (!disposed) setError(String(err));
    });
    return () => {
      disposed = true;
      requestId.current += 1;
      unlisten?.();
    };
  }, [desktop, loadDisplaySettings]);

  const changeDisplaySetting = async (command: string, args: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    try {
      await invokeBackend(command, args);
      // Changing tray visibility can also adjust the Dock mode, and vice versa.
      await loadDisplaySettings();
    } catch (err) {
      requestId.current += 1;
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const trayTitle = displaySettings?.tray_display_mode === "hidden" ? null : displaySettings?.tray_title;
  const changeTrayTitle = (change: Partial<TrayTitle>) =>
    void changeDisplaySetting("set_tray_title", { title: { ...trayTitle, ...change } });

  const windowsDesktop = desktop && navigator.userAgent.includes("Windows");
  const restartSettings = (
    <div className="space-y-3">
      <CloseSettings
        appName="Codex"
        choices={codex}
        savePreference={savePreference}
        reopenHint={windowsDesktop
          ? live ? "Эти параметры относятся к кнопке «Закрыть». Live Switch и авторежим оставляют окно открытым."
                 : "Применяется при закрытии Codex и классической смене аккаунта."
          : "Codex в Windows и macOS можно открыть после успешного переключения."}
      />
      {windowsDesktop && codex.reopen.preference !== "never" && <>
        <label className="rw-appearance rw-warning-setting">
          Сохранять свёрнутое состояние
          <input type="checkbox" checked={keepMinimized} onChange={event=>saveKeepMinimized(event.target.checked)} />
        </label>
        {minimizedError && <p role="alert">Не удалось сохранить настройку окна.</p>}
      </>}
      {(!windowsDesktop || (!live && codex.reopen.preference !== "never")) && <>
        <label className="rw-appearance rw-warning-setting">
          Продолжать диалоги после перезапуска
          <input type="checkbox" checked={autoResumeSessions} onChange={event=>onAutoResumeSessionsChange(event.target.checked)} />
        </label>
        <p className="rw-meta">После смены аккаунта и повторного запуска Codex возобновит недавние диалоги, прерванные из-за лимита или перезапуска.</p>
      </>}
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div role="dialog" aria-modal="true" aria-labelledby="settings-title" className="rw-settings bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl w-full max-w-md mx-4 shadow-xl">
        <div className="p-5 border-b border-gray-100 dark:border-gray-800">
          <h2 id="settings-title" className="text-lg font-semibold text-gray-900 dark:text-gray-100">Настройки</h2>
        </div>
        <div className="p-5 space-y-3 max-h-[65vh] overflow-y-auto">
          {windowsDesktop && <>
            <StartupSettings />
            <SectionHeading>Авторежим</SectionHeading>
            <div className="rw-method">
              <label className="rw-appearance">Переключать при исчерпании лимита
                <input type="checkbox" checked={autoSwitchEnabled} onChange={e=>onAutoSwitchEnabledChange(e.target.checked)}/>
              </label>
              <p className="rw-meta">Проверка при включении, после смены аккаунта и каждые 30 секунд. Авторежим использует Live Switch и возврат в чат независимо от ручных настроек.</p>
              <div className="rw-appearance mt-3"><span>Выбор · {autoStrategy}</span><button className="rw-settings-action rounded-lg border px-3 py-2 text-[13px]" onClick={openAutoSettings}>Настроить</button></div>
            </div>
            <SectionHeading>Ручное переключение</SectionHeading>
            <div className="rw-method">
              <label className="rw-appearance">
                Способ переключения
                <select value={live ? "live" : "classic"} onChange={event => onLiveChange(event.target.value === "live")}>
                  <option value="live">Live Switch</option>
                  <option value="classic">Классический</option>
                </select>
              </label>
              <p className="rw-meta">{live ? "Окно Codex остаётся открытым. Перезапускается только сервер. Перед сменой заверши задачи." : "Перед сменой RITWICH предложит закрыть Codex. Повторный запуск зависит от настроек ниже."}</p>
              {live && <>
                <label className="rw-appearance">
                  Восстанавливать текущий чат
                  <input type="checkbox" checked={restoreChat} onChange={e => onRestoreChatChange(e.target.checked)} />
                </label>
                <p className="rw-meta">Для получения ссылки RITWICH ненадолго активирует Codex и использует буфер обмена.</p>
                <label className="rw-appearance rw-warning-setting">
                  Показывать предупреждение перед переключением
                  <input type="checkbox" checked={warnLive} onChange={e => onWarnLiveChange(e.target.checked)} />
                </label>
                <p className="rw-meta">{warnLive ? "Перед сменой аккаунта RITWICH запросит подтверждение." : "Аккаунт сменится сразу. Незавершённые задачи прервутся."}</p>
              </>}
            </div>
            <details key={live ? "live" : "classic"} open={!live} className="rw-method rw-restart">
              <summary>Закрытие и повторный запуск Codex</summary>
              {restartSettings}
            </details>
          </>}
          {windowsDesktop && <>
            <SectionHeading>Обучение</SectionHeading>
            <div className="rw-method">
              <TrainingOptions hidden={trainingHidden} onChange={onTrainingHiddenChange} />
              <button type="button" className="rw-settings-action mt-3 rounded-lg border px-3 py-2 text-sm"
                onClick={onStartTraining}>Пройти обучение заново</button>
              {trainingSaveError && <p role="alert">Не удалось сохранить настройки обучения.</p>}
            </div>
          </>}
          <SectionHeading>Оформление</SectionHeading>
          <label className="rw-appearance">
            Рамки
            <select value={outline} onChange={event => onOutlineChange(event.target.value)}>
              <option value="inset">Модули</option>
              <option value="cards">Карточки</option>
              <option value="sections">Секции</option>
            </select>
          </label>
          <label className="rw-appearance">
            Инфографика
            <select value={meterStyle} onChange={event => onMeterChange(event.target.value)}>
              <option value="dots">Точечная</option>
              <option value="line">Линейная</option>
            </select>
          </label>
          <div className="rw-sample rw-meta" aria-hidden="true">
            Пример <QuotaMeter value={64} label="Пример" /> 64%
          </div>
          {desktop && (
            <>
              <SectionHeading>Общие настройки</SectionHeading>
              {displaySettings ? (
                <>
                  <label htmlFor="tray-display-mode" className="block text-sm font-medium text-gray-900 dark:text-gray-100">Значок в трее</label>
                  <select
                    id="tray-display-mode"
                    value={displaySettings.tray_display_mode}
                    disabled={saving}
                    onChange={(event) => void changeDisplaySetting("set_tray_display_mode", { mode: event.target.value })}
                    className={SELECT_CLASS_NAME}
                  >
                    <option value="icon_and_session">Значок и лимиты</option>
                    <option value="active_usage_text">Только лимиты</option>
                    <option value="hidden">Скрыть</option>
                  </select>
                  {trayTitle && (
                    <>
                      <label htmlFor="tray-limits" className="block text-sm font-medium text-gray-900 dark:text-gray-100">Лимиты в трее</label>
                      <select
                        id="tray-limits"
                        value={trayTitle.limits}
                        disabled={saving}
                        onChange={(event) => changeTrayTitle({ limits: event.target.value as TrayTitle["limits"] })}
                        className={SELECT_CLASS_NAME}
                      >
                        <option value="auto">Автоматически</option>
                        <option value="session">5 часов</option>
                        <option value="week">Неделя</option>
                        <option value="both">5 часов и неделя</option>
                      </select>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        В трее отображается остаток выбранного лимита Codex.
                      </p>
                    </>
                  )}
                  {displaySettings.dock_display_mode !== null && (
                    <>
                      <label htmlFor="dock-display-mode" className="block text-sm font-medium text-gray-900 dark:text-gray-100">Dock Icon</label>
                      <select
                        id="dock-display-mode"
                        value={displaySettings.dock_display_mode}
                        disabled={saving}
                        onChange={(event) => void changeDisplaySetting("set_dock_display_mode", { mode: event.target.value })}
                        className={SELECT_CLASS_NAME}
                      >
                        <option value="show_in_dock">Show in Dock</option>
                        <option value="menu_bar_only">Menu Bar Only</option>
                      </select>
                      <p className="text-xs text-gray-500 dark:text-gray-400">At least one of the Dock or tray icons stays visible so you can reopen RITWICH.</p>
                    </>
                  )}
                </>
              ) : !error && <p className="text-sm text-gray-500 dark:text-gray-400">Загрузка настроек…</p>}
              {error && <p role="alert" className="text-sm text-red-600 dark:text-red-300">Ошибка обновления настроек: {error}</p>}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Обновления</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {appVersion ? `Версия v${appVersion}. ` : ""}Проверка при запуске и каждые 6 часов.
                  </p>
                </div>
                <button type="button" onClick={handleCheckForUpdates}
                  className="rw-settings-action shrink-0 rounded-lg border px-3 py-2 text-xs font-medium">
                  Проверить обновления
                </button>
              </div>
            </>
          )}
          {!windowsDesktop && <><SectionHeading>Настройки Codex</SectionHeading>{restartSettings}</>}
              {!navigator.userAgent.includes("Windows") && <>
              <label className="flex items-start gap-2 text-sm font-medium text-gray-900 dark:text-gray-100">
                <input type="checkbox" checked={autoSwitchEnabled} onChange={(event) => onAutoSwitchEnabledChange(event.target.checked)} disabled={!desktop} className="mt-0.5 h-4 w-4 shrink-0" />
                Переключать аккаунт при исчерпании лимита
              </label>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                RITWICH раз в минуту проверяет лимиты и выбирает следующий сохранённый аккаунт с доступным остатком. Если запущены только поддерживаемые сеансы, Codex закроется и откроется снова независимо от настройки ручного перезапуска. Восстановление диалогов зависит от опции выше. При принудительном закрытии возможна потеря данных. Расширения Codex в VS Code также прервут работу. Пауза 5 минут после переключения или ошибки.
              </p>
              </>}
        </div>
        <div className="flex justify-end p-5 border-t border-gray-100 dark:border-gray-800">
          <button onClick={onClose} disabled={saving} className="rw-settings-action px-4 py-2 text-sm font-medium rounded-lg border disabled:opacity-50">Готово</button>
        </div>
      </div>
    </div>
  );
}

type StartupMode = "off" | "window" | "tray" | "other";
function StartupSettings() {
  const [mode, setMode] = useState<StartupMode>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    invokeBackend<StartupMode>("windows_startup", {mode: null})
      .then(value => { if (alive) setMode(value); })
      .catch(() => { if (alive) setError("Не удалось прочитать настройки автозапуска."); });
    return () => { alive = false; };
  }, []);
  async function save(next: StartupMode) {
    setSaving(true);
    setError("");
    try {
      setMode(await invokeBackend<StartupMode>("windows_startup", { mode: next }));
    } catch {
      setError("Не удалось сохранить автозапуск. Проверьте путь к программе и права доступа.");
    } finally { setSaving(false); }
  }
  const enabled = mode === "window" || mode === "tray";
  return <div className="rw-method">
    <label className="rw-appearance font-medium">
      Автозапуск с Windows
      <input type="checkbox" className="h-4 w-4" disabled={!mode || saving}
        checked={enabled} onChange={e => save(e.target.checked ? "window" : "off")} />
    </label>
    {mode === "other" && <p className="rw-meta">Автозапуск настроен для другой копии RITWICH. Включи его здесь, чтобы заменить путь. <button className="underline" disabled={saving} onClick={() => save("off")}>Отключить старый</button></p>}
    {enabled && <select className={`mt-3 ${SELECT_CLASS_NAME}`}
      aria-label="Режим автозапуска" value={mode} disabled={saving}
      onChange={e => save(e.target.value as StartupMode)}>
      <option value="window">Открывать окно при входе в Windows</option>
      <option value="tray">Запускать свёрнутым в трей</option>
    </select>}
    {error && <p role="alert" className="rw-meta">{error}</p>}
  </div>;
}
