import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PublicKey,SystemProgram } from '@solana/web3.js';
import { SQUADS_PROGRAM,vaultAddress,prepare } from '../clawd-treasury/review.mjs';
const program=new PublicKey(SQUADS_PROGRAM);
test('128 Squads vault PDA cases match SDK across multisigs and vault indices',()=>{
 for(let i=0;i<128;i++){
   const m=new PublicKey(createHash('sha256').update('multisig:'+i).digest()),index=(i*37)%256;
   const [expected]=PublicKey.findProgramAddressSync([Buffer.from('multisig'),m.toBuffer(),Buffer.from('vault'),Buffer.from([index])],program);
   assert.equal(vaultAddress(m.toBase58(),index),expected.toBase58());
 }
});
test('SOL instruction matches official SystemProgram transfer',()=>{
 const m=new PublicKey(Buffer.alloc(32,7)),recipient=new PublicKey(Buffer.alloc(32,8));
 const p=prepare({schema:'clawd/treasury-policy/v1',repositoryId:'123',policyVersion:'v1',network:'devnet',multisig:m.toBase58(),vaultIndex:255,maxSol:'1'},
 {repositoryId:'123',pullRequest:'1',mergeCommit:'a'.repeat(40),recipient:recipient.toBase58(),amount:'0.1'},{repositoryId:'123',policyCommit:'b'.repeat(40)});
 const ix=SystemProgram.transfer({fromPubkey:new PublicKey(p.intent.vault),toPubkey:recipient,lamports:100000000n});
 assert.equal(p.innerInstruction.programId,ix.programId.toBase58());
 assert.deepEqual(p.innerInstruction.keys,ix.keys.map(k=>({...k,pubkey:k.pubkey.toBase58()})));
 assert.deepEqual(Buffer.from(p.innerInstruction.dataBase64,'base64'),ix.data);
});
