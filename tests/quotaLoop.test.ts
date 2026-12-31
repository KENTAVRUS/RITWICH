import {test} from "node:test";
import assert from "node:assert/strict";
import {LIVE_CHECK_MS,quotaLoop} from "../src/lib/quotaLoop.ts";

function fixture(run=async()=>{}) {
  let time=0,blocked=false;
  const calls=[];
  const timers=new Map();
  const loop=quotaLoop(LIVE_CHECK_MS,()=>blocked,async()=>{
    calls.push(time);
    await run();
  },(delay,fn)=>{
    timers.set(fn,time+delay);
    return ()=>timers.delete(fn);
  },()=>time);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  return {loop,calls,settle,block:b=>{blocked=b;loop.poll();},async advance(ms){
    time+=ms;
    for(const [fn,at] of Array.from(timers)){
      if(at<=time){timers.delete(fn);fn();}
    }
    await settle();
  }};
}

test("immediate launch, 30 second polls and disabling",async()=>{
 const f=fixture();
 f.loop.request();await f.settle();
 await f.advance(29999);assert.deepEqual(f.calls,[0]);
 await f.advance(1);await f.advance(30000);
 f.loop.stop();await f.advance(40000);
 assert.deepEqual(f.calls,[0,30000,60000]);
});
test("manual switch does not inherit the previous profile's delay",async()=>{
 const f=fixture();
 f.loop.request();await f.settle();
 await f.advance(1000);
 f.block(true);f.loop.request();
 await f.advance(2000);f.block(false);await f.settle();
 await f.advance(27000);await f.advance(3000);
 assert.deepEqual(f.calls,[0,3000,33000]);
});
test("resume as soon as the startup load or an overdue modal clears",async()=>{
 const f=fixture();
 f.block(true);f.loop.request();
 await f.advance(500);f.block(false);await f.settle();
 f.block(true);await f.advance(30000);await f.advance(9500);
 f.block(false);await f.settle();
 assert.deepEqual(f.calls,[500,40000]);
});
test("a slow read never overlaps a new selection or duplicate wakeups",async()=>{
 let finish;
 const f=fixture(()=>new Promise(resolve=>{finish=resolve;}));
 f.loop.request();await f.advance(1000);
 f.loop.request();f.loop.request();f.loop.poll();
 assert.deepEqual(f.calls,[0]);
 finish();await f.settle();
 assert.deepEqual(f.calls,[0,1000]);
 f.loop.stop();finish();await f.settle();await f.advance(31000);
 assert.deepEqual(f.calls,[0,1000]);
});
