import {test} from "node:test";
import assert from "node:assert/strict";
import {selection,availableAt,rank,runLiveAuto,defaults} from "../src/lib/liveAuto.ts";

const profile=(id,five,week)=>({id,is_active:id==="source",auth_mode:"chat_g_p_t",usage:{account_id:id,primary_used_percent:100-five,secondary_used_percent:100-week}});
const accounts=[profile("source",0,99),profile("short",95,10),profile("long",5,94),profile("both",60,65)];
for(const [mode,id] of [["five","short"],["week","long"],["balanced","both"]]){
  test("select "+mode,()=>assert.equal(rank(accounts,mode)[0].account.id,id));
}
test("reject stale, exhausted, active and partial quotas",()=>{
  const stale=profile("stale",99,99);
  stale.usage.primary_resets_at=1;
  assert.deepEqual(rank([stale,profile("source",99,99),profile("empty",0,60),profile("partial",60,undefined)],"five"),[]);
});
const id="01234567-aaaa-bbbb-cccc-123456789012";
async function exercise({pool=accounts,recheck,mode="balanced",state="quota",different=false,send=true,cancel=false,available=false,pin=undefined,failure="",observe=()=>{}}={}){
 let active=pool[0], links=0;
 const queried=new Set();
 const writes=[];
 const read=async(cmd,args)=>{
  switch(cmd){
   case "get_live_active_account_info":return active;
   case "get_usage":{
    const a=pool.find(a=>a.id===args.accountId);
    if(queried.has(a.id) && recheck)return recheck(a);
    queried.add(a.id);
    return available ? profile("source",10,10).usage : a.usage;
   }
   case "live_desktop_available":return true;
   case "list_accounts":return pool;
   case "capture_current_chat":if(failure) throw failure; return "codex://threads/"+(links++ && different?id.replace("aaaa","1111"):id);
   case "auto_chat_state":return {state,stamp:42};
   default:throw Error(cmd);
  }
 };
 const result=await runLiveAuto({...defaults,send,strategy:mode},read,async(cmd,args)=>{
  writes.push([cmd,args]);
  if(cmd==="live_switch")active=pool.find(a=>a.id===args.accountId);
  return true;
 },()=>cancel,()=>{},async()=>{},()=>{},async()=>{},pin);
 observe(result);
 return writes;
}
test("resume once in original chat",async()=>{
 assert.deepEqual(await exercise(),[["live_switch",{accountId:"both",expectedActiveId:"source"}],["open_codex_recovery_conversation",{sessionId:id}],["queue_auto_continue",{sessionId:id,stamp:42,expectedAccountId:"both",message:"Далее"}]]);
});
for (const opts of [{state:"idle"},{different:true},{send:false}]) test("skip message "+JSON.stringify(opts),async()=>assert.equal((await exercise(opts)).length,2));
for (const opts of [{cancel:true},{available:true},{state:"busy"}]) test("skip switch "+JSON.stringify(opts),async()=>assert.deepEqual(await exercise(opts),[]));

const choice={sourceId:"source",sessionId:id};
test("manual choice works even if the shortcut fails and never proves the destination",async()=>{
 const writes=await exercise({pin:choice,failure:"timeout"});
 assert.deepEqual(writes,[["live_switch",{accountId:"both",expectedActiveId:"source"}],["open_codex_recovery_conversation",{sessionId:id}]]);
});
test("manual choice is bound to the source profile and a verified local session",async()=>{
 for(const data of [{pin:{...choice,sourceId:"old"}},{pin:{...choice,sessionId:"bogus"}},{pin:choice,state:"unknown"},{pin:choice,state:"busy"}])
  assert.deepEqual(await exercise(data),[]);
});
test("capture errors are visible without switching",async()=>{
 for(const [failure,expected] of [["format",/буфере/],["timeout",/Ctrl/],["multiple",/несколько/],["owner",/переднем/],["cloud",/ChatGPT/]]){
  let report;
  assert.deepEqual(await exercise({failure,observe:r=>report=r}),[]);
  assert.match(report.message,expected);
 }
});
test("no continuation to an unverified destination",async()=>{
 const writes=await exercise({pin:{...choice,sessionId:id.replace("aaaa","cccc")}});
 assert.equal(writes.length,2);
});

const now=Math.floor(Date.now()/1000);
function timed(name,five,week,shortReset,longReset) {
 const a=profile(name,five,week);
 a.usage.primary_resets_at=shortReset==null?null:now+shortReset;
 a.usage.secondary_resets_at=longReset==null?null:now+longReset;
 return a;
}
test("effective reset is when all blocking windows have reset",()=>{
 assert.equal(availableAt(timed("a",0,10,3600,5000).usage),now+3600);
 assert.equal(availableAt(timed("a",20,0,120,600).usage),now+600);
 assert.equal(availableAt(timed("a",0,0,120,600).usage),now+600);
 assert.equal(availableAt(timed("a",0,0,3600,120).usage),now+3600);
});
test("no speculative reset when data is missing, invalid or expired",()=>{
 for (const [s,w] of [[-60,120],[null,120],[NaN,120],[120,null],[Infinity,60]]) {
  assert.equal(availableAt(timed("a",0,0,s,w).usage),undefined);
 }
});

const dry=[
 timed("source",0,15,3600,4000),
 timed("double",0,0,120,7200),
 timed("weekly",40,0,300,900),
];
for (const mode of ["five","week","balanced"]) {
 test("all empty: choose earliest usable reset without queuing a message · "+mode,async()=>{
  let result;
  const writes=await exercise({pool:dry,mode,observe:v=>result=v});
  assert.equal(result.waiting,true);
  assert.deepEqual(writes,[["live_switch",{accountId:"weekly",expectedActiveId:"source"}],["open_codex_recovery_conversation",{sessionId:id}]]);
 });
 test("any usable profile takes precedence over upcoming reset · "+mode,async()=>{
  const pool=[...dry,...accounts.slice(1)];
  assert.equal((await exercise({pool,mode}))[0][1].accountId,rank(accounts,mode)[0].account.id);
 });
}
test("keep current profile when its reset is first or tied, even after switching", async()=>{
 for (const delay of [400,900]) {
  const pool=[timed("source",0,80,delay,1400),...dry.slice(1)];
  assert.deepEqual(await exercise({pool}),[]);
  assert.equal(selection(pool.reverse(),"week").resets[0].account.id,"source");
 }
 const again=dry.map(a=>({...a,is_active:a.id==="weekly"}));
 assert.equal(selection(again,"balanced").resets[0].account.is_active,true);
});
test("no speculative switch when a profile is unavailable or unconfirmed",async()=>{
 const unknown=timed("unknown",0,70,100,900);
 unknown.usage.error="network";
 assert.deepEqual(await exercise({pool:[...dry,unknown]}),[]);
 assert.deepEqual(await exercise({pool:[profile("source",0,80),profile("other",0,50)]}),[]);
});
test("re-read the source and winner, abort if reset order changed",async()=>{
 const recheck=a=>a.id==="weekly"?timed(a.id,40,0,300,6000).usage:a.usage;
 assert.deepEqual(await exercise({pool:dry,recheck}),[]);
});
test("busy or uncertain chats prevent a restart on the reset path", async()=>{
 for(const state of ["busy","unknown"])assert.deepEqual(await exercise({pool:dry,state}),[]);
});
