"""Exercise the guide's actual expression strings with CC v4.3's matcher."""
import json, os, re
from pathlib import Path
from lupa.lua54 import LuaRuntime
root = Path(__file__).resolve().parents[1] / 'source'
source = (root/'SIGILS-Web/packages/filter-syntax/src/index.ts').read_text(encoding='utf8')
rows = re.findall(r'\{ name: (".+?"), expression: (".+?"), meaning:', source)
examples = {json.loads(k): json.loads(v) for k,v in rows}
os.chdir(root/'CC-v4.3/SIGILS-v4.3-source/SIGILS-v4.3-source')
lua = LuaRuntime()
lua.execute("package.path = './?.lua'")
matcher = lua.eval("require('sigils.filter').getFilterFn")
def item(id, **fields):
    return dict(name=id if ':' in id else 'minecraft:'+id, **fields)
def package(address):
    return item('create:cardboard_package',package={'address':address})
iron = item('iron_ingot',displayName='铁锭',tags={'forge:ingots/iron':True},nbt='a1b200ff')
gold = item('gold_ingot',displayName='金锭',nbt='0000')
stone,dirt = item('stone'),item('dirt')
warehouse,factory,other = map(package,['warehouse','factory','Depot'])
unknown = item('create:cardboard_package')
raw,red,bricks = item('raw_iron_ingot'),item('redstone'),item('stone_bricks')
addon = item('createplus:screw')
cases = {
 '白名单': ([iron,raw],[gold]), '黑名单': ([gold],[iron,raw]),
 '并列白名单': ([iron,gold,raw],[dirt]), '并列黑名单': ([stone,dirt],[iron,gold,raw]),
 '同时满足': ([iron,item('iron_ore')],[gold,item('other:iron_ingot')]),
 '白名单加排除': ([iron,raw],[dirt,item('iron_ore'),item('deepslate_iron_ore')]),
 '多组并列': ([iron,item('create:zinc_ingot')],[item('create:iron_ingot'),item('zinc_ingot')]),
 '显示名': ([iron],[gold]), '模组白名单': ([warehouse,addon],[iron]), '模组黑名单': ([iron],[warehouse,addon]),
 '限定开头': ([stone,bricks],[red]), '限定结尾': ([stone,red],[bricks]),
 '精确匹配': ([stone,item('other:stone')],[red,bricks]), '完整 ID': ([iron],[item('other:iron_ingot'),raw,gold]),
 'Lua 任意长度': ([iron,item('ironingot')],[gold,raw,item('iron_ingot_block')]),
 '标签 $': ([iron],[gold]), 'NBT 哈希 ~': ([iron,item('test',nbt='00a1b2ff')],[gold]),
 '地址白名单': ([warehouse],[factory,iron,unknown,package('Warehouse')]),
 '地址黑名单': ([factory,iron],[warehouse,unknown]), '并列地址': ([warehouse,factory],[iron,unknown,other]),
 '只放行其他包裹': ([other],[warehouse,factory,iron,unknown]),
 '空地址': ([package(''),package('  ')],[warehouse,iron,unknown]),
 '含空格的地址': ([package('Main Depot')],[package('MainDepot')]),
 '旧式地址': ([package('West-Warehouse')],[factory]),
 '任意长度 *': ([package('north-'),package('north-123')],[package('south-4')]),
 '单个字符 ?': ([package('crate-北')],[package('crate-12')]),
 '字符集合': ([package('box-b')],[package('box-1')]), '排除集合': ([package('box-c')],[package('box-a')]),
 '候选与范围': ([package('north-5'),package('south-1')],[package('south-15')]),
 '转义': ([package('box-*')],[package('box-z')]),
}
assert set(cases)==set(examples) and len(rows)==len(cases),set(cases)^set(examples)
checks=0
for key,(allow,deny) in cases.items():
    match=matcher(examples[key])
    for expected,items in [(True,allow),(False,deny)]:
        for sample in items:
            assert match(lua.table_from(sample,recursive=True))==expected,(key,sample,expected)
            checks+=1
assert matcher('')(lua.table_from(iron,recursive=True))
print(len(cases),'examples,',checks,'positive/negative checks + empty filter passed')
