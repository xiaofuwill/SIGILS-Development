import WebSocket from 'ws';
export function localEditor(){
  return new WebSocket('ws://127.0.0.1:3285/',{origin:'http://127.0.0.1:8387',perMessageDeflate:false,maxPayload:49152,handshakeTimeout:9000});
}
