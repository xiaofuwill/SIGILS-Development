import { it, expect,vi } from 'vitest';
import {frames,Receiver,MAX,FRAME} from '../apps/server/src/frames';
const msg=JSON.stringify({v:2,type:'BatchRequest',reqId:'x',text:'大仓𐀀abc'.repeat(17000)});
const f=Array.from(frames(msg));
it('counts encoded UTF8, not JS characters; bounded, lossless, duplicate protected',()=>{
  const rx=new Receiver(()=>{});
  for(const s of f) expect(Buffer.byteLength(s)).toBeLessThanOrEqual(FRAME);
  expect(f.map(s=>rx.read(s)).filter(Boolean)).toEqual([msg]);
  expect(()=>rx.read(f[0]!)).toThrow();
  expect(()=>Array.from(frames('x'.repeat(MAX+1)))).toThrow();
});
it('refuses gaps, interleaved writes, excess and corruption',()=>{
  for(const bad of [f[0]!,f[2]!,'{}',JSON.stringify({...JSON.parse(f[1]!),total:MAX+1})]) {
    const rx=new Receiver(()=>{});rx.read(f[0]!);expect(()=>rx.read(bad)).toThrow();
  }
  const rx=new Receiver(()=>{});
  expect(()=>f.forEach(s=>rx.read(JSON.stringify({...JSON.parse(s),checksum:5})))).toThrow();
});
it('expires one partial and never dispatches it',()=>{
  vi.useFakeTimers();const expire=vi.fn();const rx=new Receiver(expire);
  try{rx.read(f[0]!); vi.advanceTimersByTime(10001);expect(expire).toHaveBeenCalledOnce();expect(()=>rx.read(f[1]!)).toThrow();}finally{vi.useRealTimers();}
});
