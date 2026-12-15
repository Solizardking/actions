// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction } from '@solana/spl-token';
import { associatedAddress, encode58, decode58, plan } from './plan.mjs';

const bytes = (label) => createHash('sha256').update(label).digest();
function publicWallet(label) {
  for (let i=0;i<1000;i++) {
    const key = new PublicKey(bytes(label+':'+i));
    if (PublicKey.isOnCurve(key.toBytes())) return key;
  }
  throw new Error('No curve point in deterministic fixture');
}
const sender=publicWallet('sender'), recipient=publicWallet('recipient');
const mint=new PublicKey(bytes('mint')), blockhash=new PublicKey(bytes('blockhash')).toBase58();
const token=TOKEN_PROGRAM_ID.toBase58();
const base={sender:sender.toBase58(),recipient:recipient.toBase58(),amount:'0.1',token:'SOL',network:'devnet',timeout:'1000',paymentId:'fixture:1'};
const ata=(owner,m=mint)=>getAssociatedTokenAddressSync(m,owner,true,TOKEN_PROGRAM_ID,ASSOCIATED_TOKEN_PROGRAM_ID);
const source=ata(sender),destination=ata(recipient);
const account=(owner,amount)=>({owner:token,data:{parsed:{type:'account',info:{mint:mint.toBase58(),owner:owner.toBase58(),state:'initialized',tokenAmount:{amount}}}}});
function mock(existing,expectedMessage) {
  return async (method,args)=>{
    switch(method){
      case 'getLatestBlockhash':return {value:{blockhash,lastValidBlockHeight:123}};
      case 'getFeeForMessage':assert.equal(args[0],expectedMessage);return {value:5000};
      case 'getBalance':return {value:1_000_000_000};
      case 'getMinimumBalanceForRentExemption':assert.equal(args[0],165);return 2039280;
      case 'getAccountInfo':
        if(args[0]===mint.toBase58())return {value:{owner:token,data:{parsed:{type:'mint',info:{isInitialized:true,decimals:6}}}}};
        if(args[0]===source.toBase58())return {value:account(sender,'18446744073709551615')};
        if(args[0]===destination.toBase58())return {value:existing?account(recipient,'0'):null};
    }
    throw new Error('Unexpected read-only RPC call '+method);
  };
}
test('256 independent SDK ATA and base58 vectors (on/off curve owners)',()=>{
  let on=0,off=0;
  for(let i=0;i<256;i++){
    const owner=new PublicKey(bytes('owner:'+i)), m=new PublicKey(bytes('mint:'+i));
    if(PublicKey.isOnCurve(owner.toBytes())) on++;else off++;
    assert.equal(associatedAddress(owner.toBase58(),m.toBase58()),ata(owner,m).toBase58(),'ATA vector '+i);
    assert.deepEqual(decode58(owner.toBase58()),Buffer.from(owner.toBytes()));
    assert.equal(encode58(m.toBytes()),m.toBase58());
  }
  assert.ok(on>0 && off>0);
});
async function compare(input,instructions,existing) {
  const sdkMessage=new TransactionMessage({payerKey:sender,recentBlockhash:blockhash,instructions}).compileToLegacyMessage();
  const message=Buffer.from(sdkMessage.serialize()).toString('base64');
  const sdkWire=Buffer.from(new VersionedTransaction(sdkMessage).serialize());
  const result=await plan(input,mock(existing,message));
  assert.equal(result.message,message);
  assert.deepEqual(Buffer.from(result.unsignedTransaction,'base64'),sdkWire);
  assert.equal(result.messageDigest,createHash('sha256').update(Buffer.from(message,'base64')).digest('hex'));
  assert.equal(result.executionAuthorized,false);
  assert.deepEqual(sdkWire.subarray(1,65),Buffer.alloc(64));
  return result;
}
test('SOL message and complete unsigned wire match SDK',async()=>{
  for(const [amount,lamports] of [['0.000000001',1n],['0.1',100000000n],['0.999995',999995000n]]){
    await compare({...base,amount},[SystemProgram.transfer({fromPubkey:sender,toPubkey:recipient,lamports})],false);
  }
});
test('SPL transfer checked with existing ATA matches SDK',async()=>{
  for(const [amount,raw] of [['0.000001',1n],['2.5',2500000n],['18446744073709.551615',18446744073709551615n]]){
    const r=await compare({...base,token:mint.toBase58(),amount},[createTransferCheckedInstruction(source,mint,destination,sender,raw,6)],true);
    assert.equal(r.source,source.toBase58());assert.equal(r.destination,destination.toBase58());assert.equal(r.createAta,false);
  }
});
test('SPL idempotent ATA creation plus transfer matches SDK',async()=>{
  const r=await compare({...base,token:mint.toBase58(),amount:'2.5'},[
    createAssociatedTokenAccountIdempotentInstruction(sender,destination,recipient,mint),
    createTransferCheckedInstruction(source,mint,destination,sender,2500000n,6)
  ],false);
  assert.equal(r.createAta,true);assert.equal(r.requiredLamports,'2044280');
});
