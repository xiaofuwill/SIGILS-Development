// SIGILS Local 1.2.1 R1, built from the M8.6 release (non-preview) web assets.
// Offsets are UTF-16 indices in the original JS strings, never UTF-8 byte positions.
import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');

// The seven unchanged assets are fonts and their licenses.
export const assets = {
  "/assets/index-2vfMGm89.css": ["8391111930695cdec53db64f7e1272944ccf90a565b7750ca004511cafec0ad2", "193fc1e4f57adee014004c9d7e4f9d8647b719f01ade2df55ba325a22bf7d6b6"],
  "/index.html": ["aebc982651e0cddac4fde645262b0a7c0cb976e3777d54361037d2b5f8035e83", "47652a3ddbf050d81dded115af7317bb75dad280f1424af1cf9654052bdf2503"],
  "/licenses/fusion-pixel/LICENSES/ark-pixel/OFL.txt": ["3ab41567e68e3988ba1ef16dd2644eca95ca5648ea12e7d46e6287fc0bbe5aee", "3ab41567e68e3988ba1ef16dd2644eca95ca5648ea12e7d46e6287fc0bbe5aee"],
  "/licenses/fusion-pixel/LICENSES/cubic-11/OFL.txt": ["2b6e5938e5cffa0b9e183bd05f8c363e174e7ebed1a0556e2855fd1707fa2188", "2b6e5938e5cffa0b9e183bd05f8c363e174e7ebed1a0556e2855fd1707fa2188"],
  "/licenses/fusion-pixel/LICENSES/galmuri/LICENSE.txt": ["86a3ee9495f942f0243f18c103da9faca27adb88142613edb8bb852e56c892c1", "86a3ee9495f942f0243f18c103da9faca27adb88142613edb8bb852e56c892c1"],
  "/licenses/fusion-pixel/OFL.txt": ["bc518cf64b8032c07690f33cc270c35c179255a6ac8efa7c165ebae7e8f76a63", "bc518cf64b8032c07690f33cc270c35c179255a6ac8efa7c165ebae7e8f76a63"],
  "/licenses/Minecraft-OFL.txt": ["5bf787b21c1a2cdee6050d5a676b5a4e5ebe9ca630a43e5ade8e8b05fe584a58", "5bf787b21c1a2cdee6050d5a676b5a4e5ebe9ca630a43e5ade8e8b05fe584a58"],
  "/assets/index-BrzSKUlU.js": ["199d831f6aa3d4e27c6d8ce4bf038f1309f66ac72eef48a33cb8b9c95f3a441d", "a02f9ae4d0028d0af5eba49f65cbd6e0260699aa72f50dea621b3abb7b2845f3"],
  "/assets/Minecraft-z-EYhuHf.otf": ["ebc7a7be9f69479f02875af1fe79a2b93cc868b83be4f6369ecceb45fabe5ee6", "ebc7a7be9f69479f02875af1fe79a2b93cc868b83be4f6369ecceb45fabe5ee6"],
  "/assets/fusion-pixel-12px-monospaced-zh_hans.otf-C6TmGp6u.woff2": ["0e49529cca455fb1a2c3d7095a3e4f0478a9d43a52591d7d43c91658ae3ae5fd", "0e49529cca455fb1a2c3d7095a3e4f0478a9d43a52591d7d43c91658ae3ae5fd"],
};

// Each edit holds the offset, the text removed, and its replacement.
const edits = {
  "/assets/index-BrzSKUlU.js": [
    [397239, "", "if(typeof e.ticket===\"string\"&&/^[A-Z]{16}[0-9]{1,16}$/.test(e.ticket)&&((e.control===\"confirm\"&&t===\"review\")||((e.control===\"retry\"||e.control===\"review\")&&(t===\"audit\"||t===\"running\"&&n.count>0)))){n.ticket=e.ticket;n.control=e.control}"],
    [400507, "},i,s,o){", ",lastResult:result},i,s,o){const actionAck=result?.type===\"SafetyAction\"?result.reqId:null;"],
    [402510, "", ",actionAck"],
    [496780, "", "auto_read\",\"外设暂不可读，正在复查受影响的线路\"],[\""],
    [496991, "l3({safety:e", String.raw`sigilsReason(value) {
  const text=String(value.message||"请求失败")
  const count=/^Slot limit (factory|group): used=(\d+) add=(\d+) free=(\d+) limit=(\d+) over=(\d+)$/.exec(text)
  if(count) {
    const [,scope,used,add,free,limit,over]=count
    return (scope==="group"?"单组槽位超限":"全厂槽位超限")+"。已用 "+used+" / "+limit+"，剩余 "+free+"。本次新增 "+add+"，超出 "+over+"。本次修改未保存，原有线路不受影响。为限制主控展开和保存槽位表时的内存占用，空槽也计入上限。清空物品不会减少槽位，请减少接入的槽位，或让另一台主控管理独立设备。"
  }
  if(text.includes("request slot limit")||text.includes("too many slots")||text.includes("slot limit exceeded"))return "单次请求的槽位超限。每组最多 65536，全厂最多 131072。本次修改未应用。"
  if(text==="Inventory size unavailable; check device")return "暂时无法读取设备容量。请检查外设连接后重试。"
  if(value.error==="SafetyRejected")return ({
    StockChanged:"两次读数不一致，仍保持隔离。请检查库存和设备后重新复核。",
    StaleReview:"复核已过期或状态已变化，请按最新状态重新操作。",
    Busy:"还有运输未完成，请稍后复核。",Unreadable:"设备缺失或读数异常，仍保持隔离。请检查外设后重新复核。",
    SafetyCheckFailed:"主控未能完成安全检查，请查看 CC 日志和安全标记。",
    InvalidAction:"请先核实实物和回执，再确认恢复。"
  })[text]||"主控未接受操作，请查看最新状态。"
  return text+(value.error?" ("+String(value.error)+")":"")
}
function SigilsRecovery({sample,client}) {
  const [checked,mark]=S.useState(null),[sent,record]=S.useState(null),[problem,explain]=S.useState("")
  const ticket=sample?.ticket, action=sample?.control, result=sent&&client.requestResults[sent.id]
  const waiting=!!sent&&!result, done=!!result?.ok&&sent.ticket===ticket
  const locked=waiting||done||client.status!=="connected"||client.stale||client.syncing||client.mutationPending
  S.useEffect(()=>{mark(null);explain("")},[ticket])
  function request(next) {
    if(locked||!ticket||document.hidden||next==="confirm"&&checked!==ticket)return
    try {
      const id=client.sendRequest({type:"SafetyAction",action:next,ticket,...next==="confirm"?{reconciled:true}:{}})
      record({id,ticket,action:next});mark(null);explain("")
    } catch(err) {explain(err.message||"无法发出请求，请检查连接。")}
  }
  const button=(next,label,off=false)=>d.jsx("button",{type:"button",className:next==="cancel"?"":"primary-button",disabled:locked||off,onClick:()=>request(next),children:label})
  const acknowledgment=problem||(waiting?"正在等待主控复查…":result&&!result.ok?result.message:done?"主控已受理，等待最新采样…":"")
  if(!action&&!acknowledgment)return null
  return d.jsxs("div",{className:"sigils-recovery",children:[
    action==="retry"&&button("retry","立即复查"),
    action==="review"&&d.jsxs(d.Fragment,{children:[d.jsx("p",{children:"复核会暂停全厂调度。请核对相关设备的输入、输出和实际库存，未确认的转运不会自动重发。"}),button("review","开始复核")]}),
    action==="confirm"&&d.jsxs(d.Fragment,{children:[
      d.jsx("p",{children:"首次读取完成，运输已暂停。请核对全部受影响的实物和上次转运记录。确认后主控将再次读取，结果一致才恢复。90 秒内未确认将退出复核并保留隔离。"}),
      d.jsxs("label",{children:[d.jsx("input",{type:"checkbox",checked:checked===ticket,disabled:locked,onChange:ev=>mark(ev.target.checked?ticket:null)}),"我已核对实物和转运记录，可按当前库存恢复"]}),
      d.jsxs("div",{className:"sigils-actions",children:[button("confirm","确认恢复",checked!==ticket),button("cancel","取消复核")]})]}),
    acknowledgment&&d.jsx("p",{role:"status",className:problem||result&&!result.ok?"error":"notice",children:acknowledgment})
  ]})
}
function l3({safety:e,client`],
    [497070, "", "||e?.state===\"running\"&&e.count>0&&e.reason===\"auto_read\""],
    [497107, "e.state===\"audit\"", "(e.state===\"audit\"||e.state===\"running\")"],
    [498153, "", "!e.control&&"],
    [498193, "复核期间保持停运，等待 CC 本地复核结果", "正在复核，运输已暂停。若在 CC 开始复核，请用 C 确认或 X 取消"],
    [498356, "重试。两次读数稳定后，按当前库存恢复调度", "复查。设备重新上线且两次读数稳定后，按当前库存恢复运输"],
    [498551, "", "!e.control&&e.state!==\"review\"&&"],
    [498591, "有运输缺少有效回执，已隔离。系统不会重发该操作。\"", "运输回执未知，系统不会重发。请先核对实物，在游戏电脑按 R 复查，确认无误按 C，取消按 X。\"}),d.jsx(SigilsRecovery,{sample:e,client"],
    [537607, "", "e.type===\"SafetyAction\"||"],
    [540114, "", "||e===\"SafetyAction\""],
    [540424, "", "e.type===\"SafetyAction\"||"],
    [547167, "5", "6"],
    [554666, "`${String(Oe.message||\"请求失败\")}${Oe.error?` (${String(Oe.error)})`:\"\"}`", "sigilsReason(Oe)"],
    [555251, "", "Oe.error===\"SlotLimit\"||Oe.error===\"SafetyRejected\"?Se:"],
    [601091, "M8.6 / 本地联调", "Windows / 本地版 1.2.1 R1"],
    [601458, "服务端", "本机中继"],
    [601755, "会话码", "在游戏电脑按 E，输入四位字母"],
    [602243, "", ",autoFocus:!0"],
    [613696, "", ",client:ne"],
  ],
  "/assets/index-2vfMGm89.css": [
    [85634, "", String.raw`
.sigils-recovery{border-top:1px solid #74948480;padding-top:9px;margin-top:10px;display:grid;gap:10px;text-align:left;white-space:normal}
.sigils-recovery p{margin:0;line-height:1.6}.sigils-recovery label{display:flex;align-items:flex-start;gap:8px;line-height:1.6;cursor:pointer;color:var(--text)}
.sigils-recovery input[type=checkbox]{appearance:auto;accent-color:#50d4ac;display:block;flex:none;width:16px;height:16px;margin:2px 0 0;cursor:pointer}
.sigils-recovery button{min-height:36px;padding:6px 12px;white-space:normal}.sigils-recovery button:not(:disabled){cursor:pointer}.sigils-actions{display:flex;flex-wrap:wrap;gap:8px}.sigils-actions>*{flex:1 0 auto}.sigils-recovery .primary-button:not(:disabled){background:#94e0c0;color:#112d28;border-color:#a4e7c7}.sigils-recovery .primary-button:hover:not(:disabled){background:#b9f1dc}.sigils-recovery button:disabled{opacity:.55;cursor:default}
`],
  ],
  "/index.html": [
    [434, "M8.6 本地联调", "本地工厂编辑器"],
  ],
};

export function convert(path, input, reverse = false) {
  if (!Object.hasOwn(assets, path)) throw new Error('Unknown asset: ' + path);
  const [base, local] = assets[path];
  if (digest(input) !== (reverse ? local : base)) throw new Error('Unexpected input: ' + path);
  if (base === local) return Buffer.from(input);
  const text = Buffer.from(input).toString('utf8');
  let offset = 0, cursor = 0, output = '';
  for (const [pos, before, after] of edits[path]) {
    const start = pos + (reverse ? offset : 0);
    const [old, next] = reverse ? [after, before] : [before, after];
    if (start < cursor || !text.startsWith(old, start)) throw new Error('Edit mismatch: ' + path);
    output += text.slice(cursor, start) + next;
    cursor = start + old.length;
    offset += after.length - before.length;
  }
  const result = Buffer.from(output + text.slice(cursor), 'utf8');
  if (digest(result) !== (reverse ? base : local)) throw new Error('Unexpected result: ' + path);
  return result;
}
