import {runLiveAuto, type AutoOptions, type ChatPin} from "../lib/liveAuto";
import { useEffect, useRef, useState } from "react";
import type { AccountInfo, UsageInfo } from "../types";
import { invokeBackend, isTauriRuntime } from "../lib/platform";
import { LIVE_CHECK_MS, quotaLoop } from "../lib/quotaLoop";
import { AUTO_SWITCH_COOLDOWN_MS, AUTO_SWITCH_INTERVAL_MS, checkQuotaAutoSwitch } from "../lib/quotaAutoSwitch";

function schedule(ms:number, wake:()=>void, native:boolean) {
  let pending=true;
  const fire=()=>{
    if (!pending) return;
    pending=false;
    window.clearTimeout(timer);
    wake();
  };
  const timer=window.setTimeout(fire,ms);
  // Only the first wake-up can run, including after a manual profile change.
  if (native) void invokeBackend<boolean>("wait_auto_check",{ms})
    .then(ok=>{if(ok===true) fire();}).catch(()=>{});
  return ()=>{pending=false;window.clearTimeout(timer);};
}

export function useQuotaAutoSwitch(options: {
  enabled: boolean;
  activeId?: string;
  readUsage: (id:string)=>Promise<UsageInfo>;
  liveOptions?: AutoOptions;
  pin?: ChatPin;
  changed: () => Promise<void>;
  blocked: () => boolean;
  switchAccount: (target: AccountInfo, sourceId: string, reopen: boolean) => Promise<void>;
}) {
  const latest = useRef(options);
  latest.current = options;
  const inFlight = useRef(false);
  const switching = useRef(false);
  const cancelRequested = useRef(false);
  const loop = useRef<ReturnType<typeof quotaLoop> | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [lastCheck,setLastCheck]=useState("");
  const [status, setStatus] = useState("Наблюдаем за лимитами.");
  const cancelCheck = () => { cancelRequested.current = true; };
  const live=!!options.liveOptions;
  const blocked=options.blocked();

  useEffect(() => {
    if (!options.enabled || !isTauriRuntime()) return;
    let disposed = false;
    setLastCheck("");
    const check = async () => {
      inFlight.current = true;
      cancelRequested.current = false;
      setStatus("Проверяем лимиты…");
      const sourceId=latest.current.activeId;
      try {
        const read = async <T,>(command: string, args?: Record<string, unknown>) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const request = live && command==="get_usage" && typeof args?.accountId==="string"
              ? latest.current.readUsage(args.accountId) as Promise<T>
              : invokeBackend<T>(command,args);
            const value=await Promise.race([
              request,
              new Promise<never>((_, reject) => {timer=setTimeout(()=>reject(new Error("Quota check timed out")),15_000);}),
            ]);
            if (!disposed && !cancelRequested.current && command==="get_usage" && args?.accountId===sourceId) {
              setLastCheck(new Date().toLocaleTimeString("ru-RU"));
            }
            return value;
          } finally { if (timer) clearTimeout(timer); }
        };
        const cancelled = () => cancelRequested.current || disposed || !latest.current.enabled ||
          (!switching.current && (latest.current.blocked() || latest.current.activeId!==sourceId));
        const liveOptions = latest.current.liveOptions;
        const result = liveOptions ? await runLiveAuto(liveOptions, read, invokeBackend, cancelled, busy => {
          switching.current = busy;
          setBusy(busy);
        }, latest.current.changed, setStatus, undefined, latest.current.pin) : await checkQuotaAutoSwitch({
          invoke: read,
          cancelled,
          switchAccount: async (...args) => {
            switching.current = true;
            setBusy(true);
            setStatus("Quota exhausted. Switching accounts…");
            await latest.current.switchAccount(...args);
          },
        });
        if (!disposed) setStatus(result.message);
        if (!live && result.switched) monitor.defer(AUTO_SWITCH_COOLDOWN_MS);
      } catch {
        if (!disposed) {
          const message=switching.current?"Проверьте аккаунт и чат в Codex.":"Не удалось проверить лимиты.";
          setStatus(message+(live?" Повтор через 30 секунд.":" Повтор через 5 минут."));
        }
        if (!live) monitor.defer(AUTO_SWITCH_COOLDOWN_MS);
      } finally {
        inFlight.current = false;
        switching.current = false;
        setBusy(false);
        if (disposed) loop.current?.poll();
      }
    };
    const monitor=quotaLoop(live?LIVE_CHECK_MS:AUTO_SWITCH_INTERVAL_MS,
      ()=>inFlight.current || latest.current.blocked(),check,(ms,wake)=>schedule(ms,wake,live));
    loop.current=monitor;
    const resume=()=>monitor.poll();
    window.addEventListener("focus",resume);
    document.addEventListener("visibilitychange",resume);
    return () => {
      disposed=true;
      monitor.stop();
      loop.current=undefined;
      window.removeEventListener("focus",resume);
      document.removeEventListener("visibilitychange",resume);
    };
  }, [options.enabled,live]);

  // A manual switch cancels the previous read synchronously. When its account
  // is committed the new check is due now, even if loading is still underway.
  useEffect(()=>{
    if (!options.enabled || switching.current) return;
    if (live) {
      if (inFlight.current) cancelCheck();
      setLastCheck("");
      loop.current?.request();
    } else loop.current?.poll();
  },[options.enabled,options.activeId,options.liveOptions,options.pin,live]);

  useEffect(()=>{
    if (blocked || !options.enabled) return;
    if (live && cancelRequested.current && !switching.current) loop.current?.request();
    else loop.current?.poll();
  },[blocked,options.enabled,live]);

  return { busy, switching, cancelCheck, status, lastCheck };
}
