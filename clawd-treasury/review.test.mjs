import test from 'node:test';
import assert from 'node:assert/strict';
import { encode58, isOnCurve, decode58 } from '../clawd-payout/plan.mjs';
import { prepare,vaultAddress } from './review.mjs';
const addr=n=>encode58(Buffer.alloc(32,n));
const policy={schema:'clawd/treasury-policy/v1',repositoryId:'123',policyVersion:'v1',network:'devnet',multisig:addr(7),vaultIndex:0,maxSol:'1'};
const request={repositoryId:'123',pullRequest:'42',mergeCommit:'a'.repeat(40),recipient:addr(8),amount:'0.1'};
const context={repositoryId:'123',policyCommit:'b'.repeat(40)};
const run=(p={},r={},c={})=>prepare({...policy,...p},{...request,...r},{...context,...c});
test('review package binds exact SOL instruction and derived vault',()=>{
 const x=run();assert.equal(x.state,'REVIEW_REQUIRED');assert.equal(x.executionAuthorized,false);assert.equal(x.proposalCreated,false);
 assert.equal(x.reservationAcquired,false);assert.equal(x.policyTrustVerified,false);assert.equal(x.mergeVerified,false);assert.equal(x.recipientOwnershipVerified,false);
 assert.equal(x.intent.amountLamports,'100000000');assert.equal(x.intent.vault,vaultAddress(policy.multisig,0));
 assert.ok(!isOnCurve(decode58(x.intent.vault)));
 assert.deepEqual(x.innerInstruction.keys,[{pubkey:x.intent.vault,isSigner:true,isWritable:true},{pubkey:request.recipient,isSigner:false,isWritable:true}]);
 const b=Buffer.from(x.innerInstruction.dataBase64,'base64');assert.equal(b.readUInt32LE(0),2);assert.equal(b.readBigUInt64LE(4),100000000n);
});
test('stable payment slot and digest change on modified economic intent',()=>{
 const a=run(),b=run({policyVersion:'v2'},{recipient:addr(9),amount:'0.2',mergeCommit:'c'.repeat(40)});
 assert.equal(a.intent.paymentId,b.intent.paymentId);assert.notEqual(a.intentDigest,b.intentDigest);
 assert.equal(a.intentDigest,run({},{amount:'0.100'}).intentDigest);
 assert.notEqual(a.intent.paymentId,run({},{pullRequest:'43'}).intent.paymentId);
});
test('reject mismatches, invalid amounts, treasury recipient and extra authorization fields',()=>{
 for(const [p,r,c] of [[{repositoryId:'124'},{},{}],[{},{repositoryId:'124'},{}],[{},{},{repositoryId:'124'}],[{},{amount:'1.000000001'},{}],[{},{amount:'0'},{}],[{},{amount:'1e-2'},{}],[{vaultIndex:256},{},{}],[{network:'testnet'},{},{}],[{},{recipient:vaultAddress(policy.multisig,0)},{}],[{},{recipient:policy.multisig},{}],[{},{executionAuthorized:true},{}],[{},{mergeCommit:'main'},{}],[{},{},{policyCommit:'main'}]])assert.throws(()=>run(p,r,c));
});
