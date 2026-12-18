from pathlib import Path
import hashlib, shutil, sys
root=Path(__file__).resolve().parents[1]
src=root.parent/'sigils-M8.2'/'02-源码'
dst=root/'02-源码'
manifest=Path(__file__).with_name('baseline.sha256')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
if '--verify' in sys.argv:
    files=[row.split('  ',1) for row in manifest.read_text('utf8').splitlines()]
    changed = [p for h,p in files if sha(src/p)!=h]
    print('baseline:',len(files),sha(manifest))
    print('changed in original:', changed)
    print('changed in copy:',[p for h,p in files if not (dst/p).is_file() or sha(dst/p)!=h])
    if changed: raise SystemExit(1)
else:
    dst.mkdir(exist_ok=False)
    skip={'.git','node_modules','dist','dist-extra','dist-review','build','.venv','.cache','__pycache__','.vite','coverage','test-results','playwright-report'}
    rows=[]
    for folder,dirs,names in src.walk():
        dirs[:]=[d for d in dirs if d not in skip and not (folder/d).is_junction() and not (folder/d).is_symlink()]
        for name in names:
            f=folder/name; p=f.relative_to(src)
            if f.is_symlink() or f.suffix in {'.log','.pyc','.tmp','.tsbuildinfo'} or (f.suffix in {'.png','.jpg','.webp'} and (len(p.parts)==1 or 'browser-check' in p.parts)):continue
            out=dst/p;out.parent.mkdir(exist_ok=True,parents=True);shutil.copy2(f,out)
            h=sha(f);assert sha(out)==h;rows.append(h+'  '+p.as_posix())
    manifest.write_text('\n'.join(sorted(rows))+'\n','utf8',newline='\n');print(len(rows),sha(manifest));print(sorted(x.name for x in dst.iterdir()))
