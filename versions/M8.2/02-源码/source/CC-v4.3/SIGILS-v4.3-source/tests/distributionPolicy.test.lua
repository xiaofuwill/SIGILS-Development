-- Pure scheduling oracle. Integration tests separately exercise the real transport.
local now, ctx = 0, nil
os.clock=function() return now end
os.epoch=function() return now*1000 end
package.loaded['sigils.distributionTransport']={prepare=function() return ctx end}
local D=require('sigils.distribution')
local function fixture(mode,n,limit)
  local g={mode=mode,enabled=true,intervalTicks=0,members={},limit=limit or 0}
  local f={pipes={},distributions={d=g}}
  local amounts={}
  for i=1,n do
    local id='p'..i
    g.members[i]={pipeId=id,weight=i}
    f.pipes[id]={from='src',to='dst'..i}
    amounts[i]=0
  end
  local function round(available,receipt,caps,ratios)
    local calls=0
    ctx={available=available,rows={},send=function(r,k)
      calls=calls+1
      assert(k>0 and k%1==0 and calls<=n*n)
      local moved,prior=k,nil
      if receipt then moved,prior=receipt(r.index,k,calls) end
      amounts[r.index]=amounts[r.index]+(moved or prior or 0)
      return moved,prior
    end}
    for i,m in ipairs(g.members) do
      ctx.rows[i]={pipeId=m.pipeId,cap=caps and caps[i] or available,ratio=ratios and ratios[i]}
    end
    D.run(f,'d',g,nil,function()return true end)
    local view=D.snapshot(f).d
    local sum=0
    for i,m in ipairs(view.members) do
      assert(amounts[i]==m.total)
      sum=sum+m.total
    end
    assert(view.total==sum)
    return view,calls
  end
  return round,amounts,f,g
end
local function check(a,expected)
  assert(table.concat(a,',')==expected,table.concat(a,',')..' ~= '..expected)
end
local run,a,f,g=fixture('roundRobin',4,16)
for i=1,16 do run(256) end
check(a,'64,64,64,64')
run(256);run(256,function(i,k) if i==2 then return 0 end;return k end)
check(a,'80,64,80,64')
for i=1,3 do run(256) end
check(a,'96,80,80,80')
run,a=fixture('equal',3)
run(100);check(a,'33,33,33')
local _,calls=run(1);assert(calls==0);run(2);check(a,'33,33,33')
run(3);check(a,'34,34,34')
run(90,function(i,k) if i==2 then return 0 end;return k end);check(a,'79,34,79')
run,a=fixture('weighted',3)
run(600);check(a,'100,200,300')
for i=1,600 do run(1) end
check(a,'200,400,600')
run(600,function(i,k) if i==1 then return 10 end;return k end)
check(a,'210,636,954')
run(600);check(a,'310,836,1254')
-- A blocked high-weight target must not reset the other targets' single-item credits.
run,a=fixture('weighted',3)
for i=1,600 do run(1,function(index,k) if index==3 then return 0 end;return k end) end
check(a,'200,400,0')
run(600);check(a,'300,600,300')
run,a=fixture('equal',3,10)
run(100);check(a,'3,3,3')
run(100);check(a,'6,6,6')
run,a=fixture('balance',3,16)
run(64,nil,nil,{64/128,128/512,32/64});check(a,'0,16,0')
run,a=fixture('overflow',3,64)
run(100,function(i,k) if i==1 then return 0 end;return k end);check(a,'0,64,0')
run(100);check(a,'64,64,0')
run(100,function(i,k) if i==1 then return 13 end;return k end);check(a,'77,115,0')
local view,count=run(100,function()return nil,7 end)
assert(count==1 and view.state=='error');check(a,'84,115,0')
view,count=run(100,function()return 0 end)
assert(count==3 and view.state=='blocked')
run,a,f,g=fixture('equal',4,128)
run(800,nil,{64,64,64,64});check(a,'32,32,32,32')
now=5;view=D.snapshot(f).d;assert(view.recent5==0 and view.recent60==128)
now=60;view=D.snapshot(f).d;assert(view.recent60==0 and view.total==128)
g.enabled=false;assert(D.snapshot(f).d.state=='paused')
g.enabled=true;g.members[2].weight=42;assert(D.snapshot(f).d.total==0)
f.distributions={};D.prune(f);f.distributions.d=g;assert(D.snapshot(f).d.total==0)
-- Changes during an in-flight call preserve that receipt but stop the next push.
run,a,f,g=fixture('overflow',2,128)
run(128,function() g.enabled=false; return 17 end);check(a,'17,0')
print('PASS distribution strategies: 256 round-robin; equal 99+carry; weighted bulk, 600 singles and partial; balance; overflow; unknown; pause; windows')
