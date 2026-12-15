// SPDX-License-Identifier: MIT
// Local synthetic genesis accounts and read-only runtime simulations.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { PublicKey, SystemProgram } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { plan } from './plan.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
function wallet(label) {
  for(let i=0;i<1000;i++){
    const b=createHash('sha256').update(label+':'+i).digest();
    if(PublicKey.isOnCurve(b))return new PublicKey(b);
  }
  throw Error('fixture point unavailable');
}
const sender=wallet('clawd-local-sender'), existing=wallet('clawd-local-existing'), missing=wallet('clawd-local-missing'), mint=wallet('clawd-local-mint'), frozen=wallet('clawd-local-frozen');
const ata=o=>getAssociatedTokenAddressSync(mint,o);
const source=ata(sender), dest=ata(existing), fresh=ata(missing), frozenAta=ata(frozen);
const token=TOKEN_PROGRAM_ID.toBase58(), system=SystemProgram.programId.toBase58();
const startSol=10_000_000_000, recipientSol=1_000_000_000, startTokens=5_000_000n;
const dataMint=Buffer.alloc(82);
dataMint.writeBigUInt64LE(6_000_000n,36);dataMint[44]=6;dataMint[45]=1;
function tokenData(owner,amount,state=1){
  const b=Buffer.alloc(165);
  mint.toBuffer().copy(b,0);owner.toBuffer().copy(b,32);b.writeBigUInt64LE(amount,64);b[108]=state;return b;
}
const fixtures=[
 ['sender',sender,startSol,system,Buffer.alloc(0)],
 ['existing',existing,recipientSol,system,Buffer.alloc(0)],
 ['missing',missing,recipientSol,system,Buffer.alloc(0)],
 ['frozen',frozen,recipientSol,system,Buffer.alloc(0)],
 ['mint',mint,2_000_000,token,dataMint],
 ['source',source,2_039_280,token,tokenData(sender,startTokens)],
 ['destination',dest,2_039_280,token,tokenData(existing,1_000_000n)],
 ['frozen-ata',frozenAta,2_039_280,token,tokenData(frozen,0n,2)]
];
function prepare(dir){
  mkdirSync(dir,{recursive:true});
  for(const [name,key,lamports,owner,data] of fixtures){
    writeFileSync(join(dir,name+'.json'),JSON.stringify({pubkey:key.toBase58(),account:{lamports,owner,data:[data.toString('base64'),'base64'],executable:false,rentEpoch:0}})+'\n');
    console.log(key.toBase58()+' '+join(dir,name+'.json'));
  }
}
const methods=new Set(['getVersion','getHealth','getSlot','getGenesisHash','getBalance','getAccountInfo','getMinimumBalanceForRentExemption','getLatestBlockhash','getFeeForMessage','simulateTransaction']);
async function rpc(method,params=[]){
  assert.ok(methods.has(method),'read-only local method required');
  const res=await fetch('http://127.0.0.1:8899',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(15000)});
  assert.ok(res.ok,'local HTTP error');
  const j=await res.json();assert.ok(!j.error,JSON.stringify(j.error));return j.result;
}
const opts={commitment:'confirmed'};
const addr=k=>k.toBase58();
const raw=async k=>(await rpc('getAccountInfo',[addr(k),{...opts,encoding:'base64'}])).value;
const amountOf=a=>Buffer.from(a.data[0],'base64').readBigUInt64LE(64);
const input={sender:addr(sender),recipient:addr(existing),amount:'0.1',token:'SOL',network:'devnet',timeout:'15000',paymentId:'local:fixture'};
async function simulate(p,keys){
  const wire=Buffer.from(p.unsignedTransaction,'base64');
  assert.equal(wire[0],1);assert.deepEqual(wire.subarray(1,65),Buffer.alloc(64));assert.equal(p.executionAuthorized,false);
  const result=(await rpc('simulateTransaction',[p.unsignedTransaction,{encoding:'base64',commitment:'confirmed',sigVerify:false,replaceRecentBlockhash:false,accounts:{encoding:'base64',addresses:keys.map(addr)}}])).value;
  assert.equal(result.err,null,JSON.stringify({error:result.err,logs:result.logs}));
  assert.equal(result.accounts.length,keys.length);
  assert.ok(Number.isInteger(result.unitsConsumed)&&result.unitsConsumed>0);
  return result;
}
async function run(receiptFile){
  let ready=false;
  for(let i=0;i<90;i++){
    try{if(await rpc('getHealth')==='ok' && await rpc('getSlot',[opts])>=32 && (await rpc('getLatestBlockhash',[opts])).value.blockhash){ready=true;break;}}catch{}
    await new Promise(r=>setTimeout(r,1000));
  }
  assert.ok(ready,'validator not ready or confirmed slot below 32');
  // Allow genesis-loaded executable programs to become visible to the runtime before simulation.
  for(const program of [TOKEN_PROGRAM_ID,ASSOCIATED_TOKEN_PROGRAM_ID])assert.equal((await raw(program))?.executable,true,'missing SPL program '+addr(program));
  assert.equal((await raw(sender)).lamports,startSol);
  assert.equal(amountOf(await raw(source)),startTokens);
  assert.equal(await raw(fresh),null);
  const cases=[];
  async function check(name,patch,keys,inspect){
    const p=await plan({...input,...patch,paymentId:'local:'+name},rpc);
    const r=await simulate(p,keys);inspect(p,r.accounts);
    cases.push({name,result:'PASS',messageDigest:p.messageDigest,intentDigest:p.intentDigest,unitsConsumed:r.unitsConsumed,feeLamports:p.feeLamports,rentLamports:p.rentLamports});
  }
  await check('sol',{},[sender,existing],(p,[a,b])=>{
    assert.equal(b.lamports,recipientSol+100_000_000);
    assert.equal(BigInt(a.lamports),BigInt(startSol)-100_000_000n-BigInt(p.feeLamports));
  });
  await check('spl-existing',{token:addr(mint),amount:'2.5'},[sender,source,dest],(p,[a,b,c])=>{
    assert.equal(p.createAta,false);assert.equal(amountOf(b),2_500_000n);assert.equal(amountOf(c),3_500_000n);
    assert.equal(BigInt(a.lamports),BigInt(startSol)-BigInt(p.feeLamports));
  });
  await check('spl-create-ata',{token:addr(mint),recipient:addr(missing),amount:'1'},[sender,source,fresh],(p,[a,b,c])=>{
    assert.equal(p.createAta,true);assert.equal(c.owner,token);assert.equal(amountOf(b),4_000_000n);assert.equal(amountOf(c),1_000_000n);
    const data=Buffer.from(c.data[0],'base64');assert.deepEqual(data.subarray(0,32),mint.toBuffer());assert.deepEqual(data.subarray(32,64),missing.toBuffer());
    assert.equal(BigInt(c.lamports),BigInt(p.rentLamports));assert.equal(BigInt(a.lamports),BigInt(startSol)-BigInt(p.feeLamports)-BigInt(p.rentLamports));
  });
  for(const [name,patch,error] of [
    ['insufficient-sol',{amount:'11'},/Insufficient SOL/],
    ['insufficient-spl',{token:addr(mint),amount:'6'},/Insufficient source ATA/],
    ['frozen-recipient',{token:addr(mint),recipient:addr(frozen)},/Invalid or frozen/]
  ]){
    await assert.rejects(plan({...input,...patch},rpc),error);cases.push({name,result:'PASS',rejectedBeforeSimulation:true});
  }
  assert.equal((await raw(sender)).lamports,startSol);
  assert.equal((await raw(existing)).lamports,recipientSol);
  assert.equal(amountOf(await raw(source)),startTokens);
  assert.equal(amountOf(await raw(dest)),1_000_000n);
  assert.equal(await raw(fresh),null);
  const receipt={schema:'clawd/local-validator-evidence/v1',sourceCommit:process.env.GITHUB_SHA??null,validator:await rpc('getVersion'),genesisHash:await rpc('getGenesisHash'),rpc:'loopback-only',syntheticGenesis:true,signatureVerification:false,executionAuthorized:false,broadcast:false,ledgerUnchanged:true,cases};
  const body=JSON.stringify(receipt,null,2)+'\n';
  writeFileSync(receiptFile,body);console.log(body);console.log('receipt-sha256: '+sha(Buffer.from(body)));
}
if(process.argv[2]==='prepare')prepare(process.argv[3]);
else if(process.argv[2]==='run')await run(process.argv[3]);
else throw Error('expected prepare or run');
