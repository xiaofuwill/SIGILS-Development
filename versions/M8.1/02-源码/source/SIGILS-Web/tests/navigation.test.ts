import {describe,it,expect} from 'vitest';
import {sampleFactory} from '../apps/web/src/sampleFactory';
import {factoryToFlow} from '../apps/web/src/factoryToFlow';
import {centerOf, endpointNames, machinePosition, splitPosition, searchIndex} from '../apps/web/src/navigation';

describe('M7.3 viewport and search', () => {
  const {nodes} = factoryToFlow(sampleFactory);
  it('labels pipe ends by current owner without changing the saved group key', () => {
    const f = structuredClone(sampleFactory);
    const key = 'minecraft:chest_0:g1';
    f.groups[key] = { id:key, slots:[], nickname:'Inventory' };
    f.machines['machine:processing']!.groups.push(key);
    const before = JSON.stringify(f);
    expect(endpointNames(f).get(key)).toBe('Processing / 物品槽');
    expect(JSON.stringify(f)).toBe(before);
  });
  it('keeps identically named containers distinguishable', () => {
    const f = structuredClone(sampleFactory);
    f.groups['group:main']!.nickname = 'Inventory';
    f.groups['group:overflow']!.nickname = 'Inventory';
    const names = endpointNames(f);
    expect(names.get('group:main')).not.toEqual(names.get('group:overflow'));
  });
  const owner = nodes.find(n => n.id === 'machine:storage')!;
  const child = nodes.find(n => n.id === 'group:main')!;
  it('keeps space between consecutive additions and does not shift existing nodes', () => {
    const point = {x:200,y:190};
    expect(machinePosition(point, [])).toEqual({x:80,y:100});
    const placed = machinePosition(point, nodes);
    expect(placed).not.toEqual(owner.position);
    expect(owner.position).toEqual({x:80,y:100});
  });
  it('converts nested nodes to absolute flow centres', () => {
    expect(centerOf(child,nodes)).toEqual({x:80+24+Number(child.style!.width)/2,y:100+76+Number(child.style!.height)/2});
  });
  it('chooses a free row for an offscreen owner without relocating its siblings', () => {
    const old = JSON.stringify(nodes);
    const point = splitPosition({x:-500,y:1200},owner,nodes,1);
    expect(point.x).toBe(16);
    expect(point.y).toBeGreaterThan(170);
    expect(JSON.stringify(nodes)).toBe(old);
  });
  it('places the new child at a clear viewport centre when it fits', () => {
    const p = {...owner, style:{width:500,height:500}};
    const point = splitPosition({x:400,y:350}, p, nodes, 1);
    expect(centerOf({...child,position:point},[p])).toEqual({x:400,y:350.5});
  });
  it('keeps internal pipe IDs out of displayed names and result details',()=>{
    const f=structuredClone(sampleFactory);
    f.pipes['pipe:main-input']!.nickname='原料回流';
    const hits=searchIndex(f).filter(h=>h.kind==='管道');
    expect(hits.map(h=>h.label)).toEqual(['原料回流','管道']);
    for(const hit of hits) expect(hit.detail).not.toContain(hit.id);
  });
  it('indexes object IDs, nicknames, peripherals, missing markers and pipes without modifying data', () => {
    const factory = {...sampleFactory,missing:{'minecraft:chest_0':true}};
    const before = JSON.stringify(factory);
    const hits = searchIndex(factory);
    expect(hits.filter(h=>h.kind==='外设' && h.label==='minecraft:chest_0')).toHaveLength(1);
    expect(hits.find(h=>h.kind==='外设' && h.id==='group:main')?.detail).toContain('缺失');
    expect(hits.find(h=>h.label==='Storage')?.id).toBe('machine:storage');
    expect(hits.find(h=>h.kind==='管道')?.detail).toContain('→');
    expect(JSON.stringify(factory)).toBe(before);
  });
});
