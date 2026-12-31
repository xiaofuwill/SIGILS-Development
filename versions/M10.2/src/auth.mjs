import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {entropy,digest} from './store.mjs';
export function need(ok,status=403){if(!ok)throw Object.assign(new Error('denied'),{status})}
export class Passkeys {
  constructor(store,origin){this.store=store;this.origin=origin;this.rpID=new URL(origin).hostname;this.pending=new Map()}
  clean(){for(const [id,p] of this.pending)if(p.end<=Date.now())this.pending.delete(id)}
  async options(mode,body){
    this.clean();need(this.pending.size<80,429);
    const handle=entropy(),key=entropy(),rpID=this.rpID;
    let options,hash,label;
    if(mode==='enroll'){
      need(typeof body.invite==='string'&&/^[\w-]{43}$/.test(body.invite));
      hash=digest(body.invite);need(this.store.invitation(hash));
      label=String(body.label||'我的设备').trim().slice(0,32);need(label&&!/[\x00-\x1f]/.test(label),400);
      options=await generateRegistrationOptions({rpName:'SIGILS',rpID,userName:'SIGILS '+handle.slice(0,8),userID:Buffer.from(handle,'base64url'),userDisplayName:label,attestationType:'none',authenticatorSelection:{residentKey:'required',userVerification:'required'},timeout:90000});
    }else{
      need(mode==='login',404);options=await generateAuthenticationOptions({rpID,userVerification:'required',timeout:90000});
    }
    this.pending.set(digest(key),{end:Date.now()+100000,mode,handle,hash,label,challenge:options.challenge});return {options,key};
  }
  async verify(mode,key,response){
    const id=digest(key),p=this.pending.get(id);this.pending.delete(id);
    need(p&&p.mode===mode&&p.end>Date.now()&&typeof response?.id==='string');
    const base={expectedChallenge:p.challenge,expectedOrigin:this.origin,expectedRPID:this.rpID,response,requireUserVerification:true};
    if(mode==='enroll'){
      const v=await verifyRegistrationResponse(base);need(v.verified&&v.registrationInfo.userVerified&&v.registrationInfo.credential.id===response.id);
      this.store.enroll(p.hash,p.handle,p.label,v.registrationInfo.credential);
    }else{
      const d=this.store.device(response.id);need(d&&response.response?.userHandle===d.handle);
      const v=await verifyAuthenticationResponse({...base,credential:{id:d.id,publicKey:d.key,counter:d.counter}});
      need(v.verified&&v.authenticationInfo.userVerified&&this.store.advance(d,v.authenticationInfo.newCounter));
    }
    return this.store.start(response.id);
  }
}
export class Quota {
  constructor(){this.buckets=new Map()}
  take(key,limit,span=60000){
    const now=Date.now();let b=this.buckets.get(key);
    if(!b||b.until<=now){this.clean();if(this.buckets.size>=4096)return false;this.buckets.set(key,b={n:0,until:now+span})}
    return ++b.n<=limit;
  }
  clean(){for(const [k,b] of this.buckets)if(b.until<=Date.now())this.buckets.delete(k)}
}
