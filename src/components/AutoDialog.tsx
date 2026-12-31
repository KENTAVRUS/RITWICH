import { useState } from "react";
import type {AccountWithUsage} from "../types";
import {detectThread, invalidLinkMessage, localThreadId} from "../lib/threadReturn";
import {invokeBackend} from "../lib/platform";
import {selection, resetTime, strategies, type AutoOptions, type Strategy, type ChatPin, type Snapshot} from "../lib/liveAuto";

export function AutoDialog({options, accounts, masked, confirm, close, save, pin}:{
  options:AutoOptions; accounts:AccountWithUsage[]; masked:Set<string>; confirm:boolean;
  close:()=>void; pin?:ChatPin; save:(options:AutoOptions,pin?:ChatPin)=>void;
}) {
  const [draft,set]=useState(options);
  const [picked,select]=useState(pin);
  const [checking,busy]=useState(false);
  const [report,describe]=useState("");
  const active=accounts.find(a=>a.is_active)?.id;
  async function checkChat(pasted?:string) {
    if (checking) return;
    busy(true);
    describe("Проверяем чат…");
    try {
      if (pasted!==undefined) select(undefined);
      const id=pasted===undefined
        ? await detectThread(()=>invokeBackend<string>("capture_current_chat"),describe)
        : localThreadId(pasted);
      if (!id) {
        if (pasted!==undefined) describe(invalidLinkMessage(pasted));
        return;
      }
      const {state}=await invokeBackend<Snapshot>("auto_chat_state",{sessionId:id});
      if (state==="unknown") { describe("Локальная сессия для этой ссылки не найдена."); return; }
      if (pasted!==undefined) {
        if (!active) { describe("Сначала выбери активный аккаунт."); return; }
        select({sourceId:active,sessionId:id});
      }
      describe((pasted===undefined?"Найден чат · …":"Выбран чат · …")+id.slice(-6)+
        (state==="busy"?" · ждём завершения задачи.":state==="quota"?" · ответ прерван из-за лимита.":" · нет прерванного ответа."));
    } catch { describe("Не удалось проверить локальную сессию."); }
    finally { busy(false); }
  }
  const {ready:rows,resets,allEmpty}=selection(accounts,draft.strategy);
  const next=rows[0];
  const firstReset=resets[0];
  const resetRule="Если лимиты исчерпаны у всех, выбираем аккаунт, который раньше остальных снова станет доступен.";
  const name=(account:AccountWithUsage)=>masked.has(account.id)?"Скрытый аккаунт":account.name;
  const percent=(value:number)=>Number(value.toFixed(1))+"%";
  return <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[80]" onKeyDown={e=>{if(e.key==="Escape") close()}}>
    <div role="dialog" aria-modal="true" aria-labelledby="auto-title" className="rw-auto-dialog">
      <h2 id="auto-title">{confirm?"Включить авторежим?":"Настройки · Авторежим"}</h2>
      {confirm ? <>
        <p>При исчерпании лимита Live Switch сменит аккаунт и перезапустит сервер Codex. Другие незавершённые задачи могут прерваться.</p>
        <div className="rw-method">
          <div className="rw-appearance"><span>{firstReset?"Ближайший сброс":strategies[draft.strategy]}</span>
            <strong>{next?name(next.account):firstReset?name(firstReset.account):"Нет подходящего аккаунта"}</strong></div>
          {next && <p>5 часов · {percent(next.five)}　 Неделя · {percent(next.week)}</p>}
          {firstReset && <p>{resetTime(firstReset.at)} · {firstReset.account.is_active?"остаёмся на текущем аккаунте":"переключимся без отправки сообщения"}</p>}
          <p className="rw-meta">{resetRule}</p>
        </div>
        <p>{draft.send ? <>Если на новом аккаунте есть лимиты, при прерванном ответе RITWICH один раз поставит «{draft.message}» в очередь того же чата после проверки профиля и ссылки.</> : "RITWICH откроет тот же чат без отправки сообщения."}</p>
        {picked && <p>Для ближайшего переключения выбран чат · …{picked.sessionId.slice(-6)}</p>}
        <label><input type="checkbox" checked={!draft.ask} onChange={e=>set({...draft,ask:!e.target.checked})}/> Больше не показывать</label>
      </> : <>
        <div className="rw-method">
          <div className="rw-appearance"><strong>Чат для возврата</strong>
            <button type="button" disabled={checking} onClick={()=>void checkChat()}>Проверить чат</button>
          </div>
          <p className="rw-meta">Проверка ищет открытый чат без смены аккаунта. Если поиск не сработал, скопируй ссылку в Codex и вставь её ниже.</p>
          {picked ? <div className="rw-appearance mt-2"><span>На одну смену · …{picked.sessionId.slice(-6)}</span>
            <button disabled={checking} onClick={()=>{select(undefined);describe("");}}>Убрать</button></div>
          : <input type="text" aria-label="Ссылка на чат для авторежима" placeholder="Вставь codex://threads/… (Ctrl+V)" disabled={checking}
              value="" onChange={()=>{}} onPaste={e=>{e.preventDefault(); void checkChat(e.clipboardData.getData("text/plain"));}}/>}
          {report && <p role="status">{report}</p>}
          {picked && <p className="rw-meta">После сохранения откроется выбранный чат при следующей автосмене. Для отправки сообщения RITWICH заново проверит открытый чат.</p>}
        </div>
        <div className="rw-method">
          <strong>Как выбирать следующий аккаунт</strong>
          <div className="rw-strategies">{(Object.keys(strategies) as Strategy[]).map(strategy=>
            <button key={strategy} aria-pressed={draft.strategy===strategy} onClick={()=>set({...draft,strategy})}>{strategies[strategy]}</button>)}</div>
          {allEmpty ? <>
            <p>Лимиты исчерпаны у всех. {firstReset?.account.is_active?"Ближайший сброс у текущего аккаунта.":"До сброса сообщение не отправляется."}</p>
            {resets.map(r=><div key={r.account.id} className="rw-rank" data-first={r===firstReset}>
              <span>{r===firstReset?"✓ ":""}{name(r.account)}{r.account.is_active?" · текущий":""}</span>
              <span className="col-span-2">{resetTime(r.at)}</span>
            </div>)}
            {!firstReset && <p>Время сброса пока неизвестно.</p>}
          </> : <>
          <div className="rw-rank rw-meta"><span>Аккаунт</span><span>5 часов</span><span>Неделя</span></div>
          {rows.map(r=><div key={r.account.id} className="rw-rank" data-first={r===next}>
            <span>{r===next?"✓ ":""}{name(r.account)}</span><span>{percent(r.five)}</span><span>{percent(r.week)}</span>
          </div>)}
          {!next && <p>Нет другого профиля с подтверждённым остатком обоих лимитов.</p>}
          </>}
          <p className="rw-meta">{draft.strategy==="balanced"?"Сравниваем меньший остаток каждой пары и выбираем наибольший.":draft.strategy==="five"?"Выбираем максимальный остаток на 5 часов.":"Выбираем максимальный недельный остаток."} {resetRule} Перед сменой лимиты проверяются заново.</p>
        </div>
        <div className="rw-method">
          <label>Подтверждать включение авторежима<input type="checkbox" checked={draft.ask} onChange={e=>set({...draft,ask:e.target.checked})}/></label>
          <label>Продолжать прерванный ответ<input type="checkbox" checked={draft.send} onChange={e=>set({...draft,send:e.target.checked})}/></label>
          <span className="rw-meta">Сообщение для продолжения</span>
          <input type="text" aria-label="Сообщение для продолжения" maxLength={60} disabled={!draft.send} value={draft.message} onChange={e=>set({...draft,message:e.target.value})}/>
          <p className="rw-meta">Только при подтверждённом исчерпании лимита. Для завершённого ответа сообщение не отправляется.</p>
        </div>
      </>}
      <div className="flex justify-end gap-2"><button autoFocus onClick={close}>Отмена</button>
        <button className="rw-confirm-auto" disabled={checking || (draft.send&&!draft.message.trim())} onClick={()=>save({...draft,message:draft.message.trim()||"Далее"},picked)}>{confirm?"Включить авторежим":"Сохранить"}</button></div>
    </div>
  </div>;
}
