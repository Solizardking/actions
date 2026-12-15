// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const U64 = (1n << 64n) - 1n;
const P = (1n << 255n) - 19n;
const SYSTEM = '11111111111111111111111111111111';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const ATA = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const RPC = Object.freeze({
  'mainnet-beta': 'https://api.mainnet-beta.solana.com',
  devnet: 'https://api.devnet.solana.com',
  testnet: 'https://api.testnet.solana.com'
});
const fail = (message) => { throw new Error(message); };
const hash = (...parts) => createHash('sha256').update(Buffer.concat(parts)).digest();
export function decode58(s) {
  if (typeof s !== 'string' || !s.length || s.length > 44) fail('Invalid public key');
  let n = 0n;
  for (const c of s) {
    const i = alphabet.indexOf(c);
    if (i < 0) fail('Invalid public key');
    n = n * 58n + BigInt(i);
  }
  const bytes = [];
  while (n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
  const leading = s.match(/^1*/)[0].length;
  const out = Buffer.concat([Buffer.alloc(leading), Buffer.from(bytes)]);
  if (out.length !== 32) fail('Invalid public key length');
  return out;
}
export function encode58(b) {
  let n = 0n;
  for (const v of b) n = (n << 8n) | BigInt(v);
  let s = '';
  while (n) { s = alphabet[Number(n % 58n)] + s; n /= 58n; }
  for (const v of b) { if (v !== 0) break; s = '1' + s; }
  return s;
}
function key(s) { if (encode58(decode58(s)) !== s) fail('Noncanonical public key'); return s; }
const mod = n => (n % P + P) % P;
function pow(n, e) {
  let r = 1n; n = mod(n);
  while (e) { if (e & 1n) r = mod(r*n); n = mod(n*n); e >>= 1n; }
  return r;
}
const D = mod(-121665n * pow(121666n, P-2n));
// Edwards compressed-point decompression predicate, used only for PDA derivation.
export function isOnCurve(b) {
  let y = 0n;
  for (let i=31;i>=0;i--) y = (y << 8n) | BigInt(b[i]);
  const sign = y >> 255n;
  y &= (1n << 255n)-1n;
  if (y >= P) return false;
  const y2 = mod(y*y), v = mod(D*y2+1n);
  if (v === 0n) return false;
  const x2 = mod((y2-1n)*pow(v,P-2n));
  return x2 === 0n ? sign === 0n : pow(x2,(P-1n)/2n) === 1n;
}
export function associatedAddress(owner,mint) {
  const seeds = [decode58(owner),decode58(TOKEN),decode58(mint)];
  for (let bump=255;bump>=0;bump--) {
    const candidate = hash(...seeds,Buffer.from([bump]),decode58(ATA),Buffer.from('ProgramDerivedAddress'));
    if (!isOnCurve(candidate)) return encode58(candidate);
  }
  fail('Unable to derive associated token address');
}
export function units(s, decimals) {
  if (typeof s !== 'string' || s.length > 80 || !/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(s)) fail('Invalid decimal amount');
  if (!Number.isInteger(decimals) || decimals<0 || decimals>255) fail('Invalid mint decimals');
  const [whole, fraction=''] = s.split('.');
  if (fraction.length > decimals) fail('Amount exceeds mint precision');
  const n = BigInt(whole)*10n**BigInt(decimals)+BigInt(fraction.padEnd(decimals,'0') || '0');
  if (n<=0n || n>U64) fail('Amount outside positive u64 range');
  return n;
}
function rpcInteger(v) {
  if (!Number.isSafeInteger(v) || v<0) fail('Unsafe RPC integer');
  return BigInt(v);
}
function rawAmount(v) {
  if (typeof v !== 'string' || !/^(0|[1-9][0-9]{0,19})$/.test(v) || BigInt(v)>U64) fail('Invalid RPC token amount');
  return BigInt(v);
}
function short(n) {
  if (!Number.isInteger(n) || n<0 || n>65535) fail('Invalid compact length');
  const b=[]; do { b.push((n & 127) | (n>=128?128:0)); n>>=7; } while(n);
  return Buffer.from(b);
}
function u64(n) { const b=Buffer.alloc(8); b.writeBigUInt64LE(n); return b; }
const meta=(pubkey,writable=false,signer=false)=>({pubkey,writable,signer});
function ix(program,keys,data) { return {program,keys,data}; }
// Match TransactionMessage.compileToLegacyMessage account insertion order (program first).
// Compile a single-signer legacy message; no signing or sending API is present.
export function compileMessage(sender,blockhash,instructions) {
  const map=new Map([[sender,meta(sender,true,true)]]);
  for (const ins of instructions) for (const m of [meta(ins.program),...ins.keys]) {
    const prev=map.get(m.pubkey);
    map.set(m.pubkey,meta(m.pubkey,m.writable||!!prev?.writable,m.signer||!!prev?.signer));
  }
  const keys=[...map.values()].sort((a,b)=>Number(b.signer)-Number(a.signer)||Number(b.writable)-Number(a.writable));
  if (keys[0].pubkey!==sender || keys.filter(k=>k.signer).length!==1 || keys.length>256) fail('Unexpected message signers');
  const index=new Map(keys.map((k,i)=>[k.pubkey,i]));
  const encoded=instructions.map(i=>Buffer.concat([
    Buffer.from([index.get(i.program)]),short(i.keys.length),Buffer.from(i.keys.map(k=>index.get(k.pubkey))),short(i.data.length),i.data
  ]));
  return Buffer.concat([Buffer.from([1,0,keys.filter(k=>!k.signer&&!k.writable).length]),short(keys.length),
    ...keys.map(k=>decode58(k.pubkey)),decode58(blockhash),short(encoded.length),...encoded]);
}
export function readInputs(x) {
  const sender=key(x.sender), recipient=key(x.recipient);
  if (sender===recipient || sender===SYSTEM || recipient===SYSTEM) fail('Sender and recipient must be distinct non-system addresses');
  if (!isOnCurve(decode58(sender))) fail('Fee payer must be an on-curve public key');
  const token=x.token==='SOL'?'SOL':key(x.token);
  if (!Object.hasOwn(RPC,x.network)) fail('Unsupported network');
  if (typeof x.paymentId!=='string' || !/^[A-Za-z0-9][A-Za-z0-9:._/-]{0,127}$/.test(x.paymentId)) fail('Invalid payment ID');
  if (typeof x.timeout!=='string' || !/^[0-9]{1,6}$/.test(x.timeout) || Number(x.timeout)<1000 || Number(x.timeout)>300000) fail('Invalid RPC timeout');
  if (typeof x.amount!=='string' || x.amount.length>80 || !/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(x.amount)) fail('Invalid decimal amount');
  return {...x,sender,recipient,token,timeout:Number(x.timeout)};
}
export function makeRpc(network,timeout) {
  if (!Object.hasOwn(RPC,network)) fail('Unsupported network');
  const allowed=new Set(['getBalance','getAccountInfo','getMinimumBalanceForRentExemption','getLatestBlockhash','getFeeForMessage']);
  const signal=AbortSignal.timeout(timeout);
  return async (method,params)=>{
    if (!allowed.has(method)) fail('RPC method not permitted');
    const r=await fetch(RPC[network],{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal,redirect:'error'});
    if (!r.ok) fail('RPC HTTP request failed');
    const j=await r.json();
    if (j.error || !Object.hasOwn(j,'result')) fail('RPC rejected read-only request');
    return j.result;
  };
}
const commitment={commitment:'confirmed'};
const parsed={...commitment,encoding:'jsonParsed'};
function tokenAccount(a,mint,owner) {
  const p=a?.data?.parsed;
  if (a?.owner!==TOKEN || p?.type!=='account' || p.info?.mint!==mint || p.info?.owner!==owner || p.info?.state!=='initialized') fail('Invalid or frozen token account');
  return rawAmount(p.info.tokenAmount?.amount);
}
export async function plan(input,rpc) {
  const x=readInputs(input);
  const instructions=[];
  let decimals=9, rent=0n, amount, source=null,destination=null,createAta=false;
  if (x.token==='SOL') {
    amount=units(x.amount,9);
    const tag=Buffer.alloc(4); tag.writeUInt32LE(2);
    instructions.push(ix(SYSTEM,[meta(x.sender,true,true),meta(x.recipient,true)],Buffer.concat([tag,u64(amount)])));
  } else {
    const mint=(await rpc('getAccountInfo',[x.token,parsed])).value;
    const p=mint?.data?.parsed;
    if (mint?.owner!==TOKEN || p?.type!=='mint' || p.info?.isInitialized!==true) fail('Only initialized legacy SPL Token mints are supported');
    decimals=p.info.decimals; amount=units(x.amount,decimals);
    source=associatedAddress(x.sender,x.token); destination=associatedAddress(x.recipient,x.token);
    const a=(await rpc('getAccountInfo',[source,parsed])).value;
    if (tokenAccount(a,x.token,x.sender)<amount) fail('Insufficient source ATA token balance');
    const b=(await rpc('getAccountInfo',[destination,parsed])).value;
    if (b===null) {
      createAta=true;
      rent=rpcInteger(await rpc('getMinimumBalanceForRentExemption',[165,commitment]));
      instructions.push(ix(ATA,[meta(x.sender,true,true),meta(destination,true),meta(x.recipient),meta(x.token),meta(SYSTEM),meta(TOKEN)],Buffer.from([1])));
    } else tokenAccount(b,x.token,x.recipient);
    instructions.push(ix(TOKEN,[meta(source,true),meta(x.token),meta(destination,true),meta(x.sender,false,true)],Buffer.concat([Buffer.from([12]),u64(amount),Buffer.from([decimals])])));
  }
  const latest=(await rpc('getLatestBlockhash',[commitment])).value;
  const message=compileMessage(x.sender,key(latest.blockhash),instructions);
  const feeResponse=await rpc('getFeeForMessage',[message.toString('base64'),commitment]);
  const fee=rpcInteger(feeResponse.value);
  const balance=rpcInteger((await rpc('getBalance',[x.sender,commitment])).value);
  const needed=fee+rent+(x.token==='SOL'?amount:0n);
  if (balance<needed) fail('Insufficient SOL for amount, fee or recipient account rent');
  const intent={schema:'clawd/payout-intent/v1',network:x.network,paymentId:x.paymentId,sender:x.sender,recipient:x.recipient,token:x.token,amountBaseUnits:amount.toString(),decimals};
  const intentDigest=hash(Buffer.from(JSON.stringify(intent))).toString('hex');
  const wire=Buffer.concat([Buffer.from([1]),Buffer.alloc(64),message]);
  return {...intent,intentDigest,source,destination,createAta,feeLamports:fee.toString(),rentLamports:rent.toString(),requiredLamports:needed.toString(),
    balanceLamports:balance.toString(),blockhash:latest.blockhash,lastValidBlockHeight:rpcInteger(latest.lastValidBlockHeight).toString(),
    message:message.toString('base64'),unsignedTransaction:wire.toString('base64'),messageDigest:hash(message).toString('hex'),state:'UNSIGNED',executionAuthorized:false};
}
function output(values) {
  if (!process.env.GITHUB_OUTPUT) fail('GITHUB_OUTPUT is required');
  for (const [k,v] of Object.entries(values)) {
    if (/[\r\n]/.test(String(v))) fail('Unexpected output newline');
    appendFileSync(process.env.GITHUB_OUTPUT,k+'='+v+'\n');
  }
}
export async function main(env=process.env) {
  try {
    const input={sender:env.CLAWD_SENDER,recipient:env.CLAWD_RECIPIENT,amount:env.CLAWD_AMOUNT,token:env.CLAWD_TOKEN,network:env.CLAWD_NETWORK,timeout:env.CLAWD_TIMEOUT,paymentId:env.CLAWD_PAYMENT_ID};
    const validated=readInputs(input);
    const result=await plan(input,makeRpc(validated.network,validated.timeout));
    output({'plan-ready':'true',success:'false',transaction:'',error:'',plan:JSON.stringify(result),'intent-digest':result.intentDigest,'unsigned-transaction':result.unsignedTransaction});
    console.log('Unsigned payout prepared; no payment was sent.');
  } catch(e) {
    // Do not echo arbitrary RPC payloads or user-controlled errors.
    const safe='Payout preparation failed; inspect the validated inputs and RPC availability.';
    output({'plan-ready':'false',success:'false',transaction:'',error:safe,plan:'','intent-digest':'','unsigned-transaction':''});
    console.error(safe); process.exitCode=1;
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main();
