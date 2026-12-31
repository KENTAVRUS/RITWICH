// Both rows fill left to right, one complete circle at a time.
export function meterDots(width:number, height:number, percent:number) {
  if (width<1 || height<1) return {count:0, filled:0, radius:0};
  const pitch=height/2+1;
  const count=2*Math.max(1,Math.round(width/pitch));
  const radius=Math.min(2.35,width/count,height/4);
  const filled=percent<=0 ? 0 : percent>=100 ? count
    : Math.max(1,Math.min(count-1,Math.round(count*percent/100)));
  return {count,filled,radius};
}
