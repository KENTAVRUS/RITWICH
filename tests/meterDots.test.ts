import {test} from "node:test";
import assert from "node:assert/strict";
import {meterDots} from "../src/lib/meterDots.ts";

test("whole dots at fractional widths for cards and tray",()=>{
  for (const width of [1,6,75.1,268.484375,308.65,548.5,1024]) {
    for (const height of [12,14]) {
      let previous=0;
      for(let i=0;i<=1000;i++){
        const {count,filled,radius}=meterDots(width,height,i/10);
        assert.equal(count%2,0);
        assert.ok(Number.isInteger(filled) && filled>=previous && filled<=count);
        assert.ok(radius<=width/count && radius<=height/4);
        assert.equal(filled===0,i===0);
        assert.equal(filled===count,i===1000);
        previous=filled;
      }
    }
  }
});
test("two rows can lose one dot without cutting either circle",()=>{
  assert.equal(meterDots(280,14,100).count,70);
  assert.equal(meterDots(280,14,50).filled,35);
  assert.equal(meterDots(280,14,49).filled,34);
  assert.equal(meterDots(280,12,50).filled,40);
  assert.equal(meterDots(0,0,50).filled,0);
});
