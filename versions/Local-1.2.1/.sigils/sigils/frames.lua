-- WebSocket is ordered. One assembly per connection, no retry/replay on failure.
local F={MAX=2097152, FRAME=49152, CHUNK=24000}
local hx,unhx={},{}
for i=0,255 do
  local s=string.format('%02x',i); hx[string.char(i)]=s; unhx[s]=string.char(i)
end
local function sum(bytes)
  local a,b=1,0
  for i=1,#bytes do a=(a+bytes:byte(i))%65521; b=(b+a)%65521 end
  return b*65536+a
end
local seq=0
function F.send(text,reqId,send,serialize)
  assert(#text<=F.MAX,'V2 message over 2 MiB')
  if #text<=F.FRAME then send(text);return end
  seq=seq+1
  local id=tostring(os.epoch('utc'))..'-'..seq
  local n=math.ceil(#text/F.CHUNK);local checksum=sum(text)
  for i=0,n-1 do
    local chunk=text:sub(i*F.CHUNK+1,(i+1)*F.CHUNK)
    local ok,frame=serialize({type='V2Part',v=2,id=id,reqId=reqId or '',i=i,n=n,
      checksum=checksum,total=#text,payload=(chunk:gsub('.',hx))})
    assert(ok and type(frame)=='string' and #frame<=F.FRAME,'bad V2 frame')
    send(frame)
  end
end
function F.receiver()
  local active,done,queue=nil,{},{}
  local function read(text,parse)
    assert(#text<=F.FRAME,'oversize frame')
    local m=parse(text); assert(type(m)=='table' and m.v==2,'expected V2')
    if m.type~='V2Part' then assert(not active,'interleaved message');return m end
    assert(type(m.id)=='string' and #m.id<=64 and m.id:match('^[%w_-]+$') and not done[m.id])
    assert(type(m.reqId)=='string' and #m.reqId<=96 and not m.reqId:find('[^ -~]'))
    assert(type(m.total)=='number' and m.total%1==0 and m.total>F.FRAME and m.total<=F.MAX)
    assert(m.n==math.ceil(m.total/F.CHUNK) and type(m.i)=='number' and m.i%1==0 and m.i>=0 and m.i<m.n)
    assert(type(m.payload)=='string' and #m.payload==2*math.min(F.CHUNK,m.total-m.i*F.CHUNK))
    assert(not m.payload:find('[^0-9a-f]') and type(m.checksum)=='number')
    if not active then
      assert(m.i==0); active={id=m.id,reqId=m.reqId,total=m.total,checksum=m.checksum,parts={},deadline=os.epoch('utc')+10000}
    end
    local t=active
    assert(t.id==m.id and t.reqId==m.reqId and t.total==m.total and t.checksum==m.checksum and
      m.i==#t.parts and os.epoch('utc')<t.deadline,'out of sequence')
    t.parts[m.i+1]=m.payload:gsub('..',unhx)
    if #t.parts<m.n then return nil end
    local full=table.concat(t.parts); assert(#full==m.total and sum(full)==m.checksum,'checksum mismatch')
    local result=parse(full)
    assert(type(result)=='table' and result.v==2 and result.type~='V2Part' and (result.reqId or '')==t.reqId)
    done[m.id]=true; queue[#queue+1]=m.id
    if #queue>128 then done[table.remove(queue,1)]=nil end
    active=nil;return result
  end
  return {read=read,timeout=function()
    if active then return math.max(0.05,(active.deadline-os.epoch('utc'))/1000) end
  end}
end
return F
                                                        			 
