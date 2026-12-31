export const LIVE_CHECK_MS = 30_000;

// A missed deadline stays due. Loading the account list or opening a dialog
// must never consume the next check or start a second concurrent request.
export function quotaLoop(
  interval:number,
  blocked:()=>boolean,
  run:()=>Promise<void>,
  arm:(ms:number, wake:()=>void)=>()=>void,
  now=Date.now,
) {
  let due=0, stopped=false, running=false;
  let disarm:(()=>void)|undefined;
  function poll() {
    if (stopped || running) return;
    const delay=due-now();
    if (delay>0) {
      if (!disarm) disarm=arm(delay,()=>{disarm=undefined;poll();});
      return;
    }
    if (blocked()) return;
    disarm?.();
    disarm=undefined;
    running=true;
    due=now()+interval;
    void run().finally(()=>{running=false;poll();});
  }
  return {
    poll,
    request() { due=0; poll(); },
    defer(ms:number) { due=now()+ms; },
    stop() { stopped=true; disarm?.(); },
  };
}
