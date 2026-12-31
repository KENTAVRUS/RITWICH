import type { AccountInfo, AccountWithUsage, UsageInfo } from "../types";
import { quotaState } from "./quotaAutoSwitch.ts";
import { detectThread, localThreadId } from "./threadReturn.ts";

export const strategies = { five: "5 часов", week: "Неделя", balanced: "Авто" };
export type Strategy = keyof typeof strategies;
export const defaults = { strategy: "balanced" as Strategy, ask: true, send: true, message: "Далее" };
export type AutoOptions = typeof defaults;
export const optionsKey = "ritwich.auto.v4";
export function loadOptions(): AutoOptions {
  try {
    const value = JSON.parse(localStorage.getItem(optionsKey) || "{}");
    return {strategy: Object.hasOwnProperty.call(strategies,value.strategy) ? value.strategy : "balanced",
      ask:value.ask!==false, send:value.send!==false,
      message:typeof value.message==="string" ? value.message.trim().slice(0,60)||"Далее" : "Далее"};
  } catch {return defaults;}
}

export function remaining(u?: UsageInfo) {
  if (!u || u.error) return;
  const windows = [
    [u.primary_window_minutes ?? 300, u.primary_used_percent, u.primary_resets_at],
    [u.secondary_window_minutes ?? 10080, u.secondary_used_percent, u.secondary_resets_at]
  ];
  const left = (minutes:number) => {
    const w=windows.find(([m])=>m===minutes);
    const used=w?.[1];
    if (used==null || !Number.isFinite(used) || used<0 || used>=100 ||
        (w?.[2]!=null && w[2]*1000<=Date.now())) return 0;
    return 100-used;
  };
  const five=left(300), week=left(10080);
  if (five && week) return {five,week,balanced:Math.min(five,week)};
}

export function rank(accounts: AccountWithUsage[], mode:Strategy) {
  return accounts.flatMap(a=>{
    const limits=remaining(a.usage);
    return !a.is_active && a.auth_mode==="chat_g_p_t" && !a.usageLoading && a.usage?.account_id===a.id && limits
      ? [{account:a,...limits}] : [];
  }).sort((a,b)=>b[mode]-a[mode] || b.balanced-a.balanced || b.week+b.five-a.week-a.five);
}

const windowsOf = (usage:UsageInfo) => [
  {used:usage.primary_used_percent, reset:usage.primary_resets_at},
  {used:usage.secondary_used_percent, reset:usage.secondary_resets_at},
];

function future(reset:number|null, now:number): reset is number {
  return reset!=null && Number.isSafeInteger(reset) && reset*1000>now && reset<=8_640_000_000_000;
}

// A profile with two exhausted limits only becomes usable after both reset.
export function availableAt(usage?:UsageInfo, now=Date.now()): number | undefined {
  if (!usage || quotaState(usage)!=="exhausted") return;
  let latest=0;
  for (const {used,reset} of windowsOf(usage)) {
    if (used==null || !Number.isFinite(used) || used<0 || used>100) return;
    if (used!==100) continue;
    if (!future(reset,now)) return;
    latest=Math.max(latest,reset);
  }
  return latest || undefined;
}

export function byReset(accounts: AccountWithUsage[], now=Date.now()) {
  return accounts.flatMap(account=>{
    const at=availableAt(account.usage,now);
    if (!at || account.auth_mode!=="chat_g_p_t" || account.usageLoading ||
        account.usage?.account_id!==account.id) return [];
    return [{account,at}];
  }).sort((a,b)=>a.at-b.at || Number(b.account.is_active)-Number(a.account.is_active));
}

function confirmedZero(u:UsageInfo, now=Date.now()) {
  if (quotaState(u)!=="exhausted") return false;
  const empty=windowsOf(u).filter(w=>w.used===100);
  return empty.length>0 && empty.every(w=>w.reset==null || future(w.reset,now));
}

export function selection(accounts: AccountWithUsage[], mode:Strategy) {
  const profiles=accounts.filter(a=>a.auth_mode==="chat_g_p_t");
  const ready=rank(profiles,mode);
  // A failed request must not be interpreted as a zero balance.
  const now=Date.now();
  const allEmpty=!ready.length && profiles.some(a=>a.is_active) &&
    profiles.every(a=>!a.usageLoading && a.usage?.account_id===a.id && confirmedZero(a.usage,now));
  const resets=allEmpty ? byReset(profiles,now) : [];
  return {ready,resets,allEmpty};
}

export function resetTime(seconds:number) {
  return new Date(seconds*1000).toLocaleString("ru-RU",{
    day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",
  });
}

type Invoke = <T>(cmd:string,args?:Record<string,unknown>)=>Promise<T>;
export type Snapshot = {state:"idle"|"quota"|"busy"|"unknown", stamp:number};
export type ChatPin = {sourceId:string; sessionId:string};
export async function runLiveAuto(opts:AutoOptions, read:Invoke, invoke:Invoke, cancelled:()=>boolean,
  switching:(busy:boolean)=>void, changed:()=>Promise<void>, status:(msg:string)=>void,
  wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms)), pin?: ChatPin) {
  const result=(message:string, switched=false)=>({message,switched});
  const stop=()=>result("Проверка отменена.");
  const current=()=>read<AccountInfo|null>("get_live_active_account_info");
  const usage=(accountId:string)=>read<UsageInfo>("get_usage",{accountId});
  const active=await current();
  if (!active || active.auth_mode!=="chat_g_p_t") return result("Ожидаем вход в Codex.");
  const source=await usage(active.id);
  if (source.account_id!==active.id || !confirmedZero(source))
    return result(source.account_id===active.id && quotaState(source)==="available"
      ? "Лимиты доступны." : "Данные о лимитах не подтверждены.");
  if (cancelled()) return stop();
  if (!await read<boolean>("live_desktop_available")) return result("Ожидаем открытый Codex Desktop.");
  status("Сравниваем остатки лимитов…");
  const list=await read<AccountInfo[]>("list_accounts");
  const profiles:AccountWithUsage[]=[{...active,is_active:true,usage:source}];
  for (const a of list) {
    if (cancelled()) return stop();
    if (a.id===active.id || a.auth_mode!=="chat_g_p_t") continue;
    if (a.is_active) return stop();
    try { profiles.push({...a,usage:await usage(a.id),usageLoading:false}); }
    catch { profiles.push({...a,usage:undefined}); }
  }
  const plan=selection(profiles,opts.strategy);
  const reset=plan.resets[0];
  const next=plan.ready[0]?.account ?? reset?.account;
  if (!next) return result(plan.allEmpty ? "Все лимиты исчерпаны. Время сброса неизвестно."
    : "Нет доступных аккаунтов. Проверяем данные об остальных лимитах каждые 30 секунд.");
  if (next.is_active) return result("Ближайший сброс у текущего аккаунта · "+resetTime(reset.at)+". Ждём.");
  const target=next.id;
  const fresh=await usage(target);
  if (fresh.account_id!==target || (await current())?.id!==active.id || cancelled()) return stop();
  const verified=await usage(active.id);
  if (verified.account_id!==active.id || !confirmedZero(verified) || cancelled()) return stop();
  const checked=selection(profiles.map(a=>a.is_active?{...a,usage:verified}:a.id===target?{...a,usage:fresh}:a),opts.strategy);
  const waiting=checked.resets[0];
  if ((checked.ready[0]?.account ?? waiting?.account)?.id!==target || !!reset!==!!waiting)
    return result("Лимиты изменились. Повторный выбор через 30 секунд.");
  let diagnostic="";
  const capture=()=>detectThread(()=>read<string>("capture_current_chat"),message=>{diagnostic=message;});
  status("Проверяем чат…");
  if (pin && (pin.sourceId!==active.id || localThreadId("codex://threads/"+pin.sessionId)!==pin.sessionId))
    return result("Профиль или ссылка изменились. Выбери чат заново.");
  const sessionId=pin?.sessionId ?? await capture();
  if (!sessionId) return result((waiting ? "Ближайший сброс · "+resetTime(waiting.at)+". " : "Лимит исчерпан. ")+diagnostic+" Повтор через 30 секунд.");
  if (cancelled()) return stop();
  const before=await read<Snapshot>("auto_chat_state",{sessionId});
  if (before.state==="busy") return result("Лимит исчерпан. Ждём завершения задачи в чате.");
  if (before.state!=="quota" && before.state!=="idle")
    return result("Не удалось подтвердить локальную сессию чата. Переключение отложено.");
  if (cancelled()) return stop();
  if (!confirmedZero(verified) || (waiting && availableAt(fresh)!==waiting.at)) return stop();
  switching(true);
  status(waiting ? "Все лимиты исчерпаны. Выбираем ближайший сброс…" : "Лимит исчерпан. Переключаем аккаунт…");
  const stable=await invoke<boolean>("live_switch",{accountId:target,expectedActiveId:active.id});
  await changed();
  const paused="Аккаунт переключён. Проверьте чат в Codex. Сообщение не отправлено.";
  if (!stable || cancelled() || (await current())?.id!==target) return result(paused,true);
  try { await invoke("open_codex_recovery_conversation",{sessionId}); }
  catch { return result("Аккаунт переключён. Не удалось открыть чат. Сообщение не отправлено.",true); }
  if (waiting) return {...result("Аккаунт переключён. Ждём сброса · "+resetTime(waiting.at)+". Сообщение не отправлено.",true),waiting:true};
  if (!opts.send || before.state!=="quota") return result("Аккаунт переключён. Ссылка на чат передана в Codex.",true);
  status("Проверяем чат перед продолжением…");
  await wait(1800);
  if (cancelled()) return result(paused,true);
  // A pasted link is a navigation choice, never proof that the chat opened.
  const opened=await capture();
  if (!opened) return result("Аккаунт переключён. "+diagnostic+" Сообщение не отправлено.",true);
  if (opened!==sessionId || (await current())?.id!==target || cancelled()) return result(paused,true);
  const queued=await invoke<boolean>("queue_auto_continue",{sessionId,expectedAccountId:target,stamp:before.stamp,message:opts.message.trim()||"Далее"});
  return result(queued?"Аккаунт переключён. Продолжение передано в очередь Codex.":"Аккаунт переключён. Очередь не подтверждена. Проверьте чат в Codex.",true);
}
