import { DatabaseSync } from 'node:sqlite';
import { createHash,randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const entropy=()=>randomBytes(32).toString('base64url');
export const digest=value=>createHash('sha256').update(value).digest('hex');
const kinds=new Set(['owner','viewer']);
export class Store {
  constructor(dir,realm) {
    mkdirSync(dir,{recursive:true,mode:0o700});
    const db=this.db=new DatabaseSync(join(dir,'access.sqlite'));
    db.exec("PRAGMA busy_timeout=2500; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS meta(origin TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, role TEXT NOT NULL, expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, handle TEXT UNIQUE NOT NULL, key BLOB NOT NULL, counter INTEGER NOT NULL, role TEXT NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,device TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,expires INTEGER NOT NULL)");
    db.prepare('INSERT INTO meta SELECT ? WHERE NOT EXISTS (SELECT 1 FROM meta)').run(realm);
    if(db.prepare('SELECT origin FROM meta').get().origin!==realm){db.close();throw Error('凭据目录属于另一站点')}
    this.sweep();
  }
  sweep(){for(const t of ['sessions','invites']) this.db.prepare('DELETE FROM '+t+' WHERE expires<=?').run(Date.now())}
  issue(role) {
    if(!kinds.has(role))throw Error('无效角色');
    const token=entropy();this.sweep();
    this.db.prepare('INSERT INTO invites VALUES(?,?,?)').run(digest(token),role,Date.now()+600000);return token;
  }
  invitation(hash){return this.db.prepare('SELECT role FROM invites WHERE hash=? AND expires>?').get(hash,Date.now())}
  enroll(hash,handle,label,credential){
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const invite=this.invitation(hash);if(!invite)throw Error('邀请已失效');
      this.db.prepare('INSERT INTO devices VALUES(?,?,?,?,?,?,?)').run(credential.id,handle,credential.publicKey,credential.counter,invite.role,label,Date.now());
      this.db.prepare('DELETE FROM invites WHERE hash=?').run(hash);this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e}
  }
  device(id){return this.db.prepare('SELECT * FROM devices WHERE id=?').get(id)}
  advance(device,n){return this.db.prepare('UPDATE devices SET counter=? WHERE id=? AND counter=?').run(n,device.id,device.counter).changes===1}
  start(id){const token=entropy();this.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),id,Date.now()+8*3600000);return token}
  current(hash){return this.db.prepare('SELECT d.id,d.role,d.handle,d.label FROM sessions s JOIN devices d ON s.device=d.id WHERE s.hash=? AND s.expires>?').get(hash,Date.now())}
  end(hash){this.db.prepare('DELETE FROM sessions WHERE hash=?').run(hash)}
  list(){return this.db.prepare('SELECT handle,label,role,created FROM devices ORDER BY created').all()}
  remove(handle){return this.db.prepare('DELETE FROM devices WHERE handle=?').run(handle).changes===1}
  close(){this.db.close()}
}
