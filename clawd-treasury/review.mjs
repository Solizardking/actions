// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto';
import { readFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { decode58, encode58, isOnCurve, units } from '../clawd-payout/plan.mjs';

export const SQUADS_PROGRAM='SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf';
const SYSTEM='11111111111111111111111111111111';
const digest=b=>createHash('sha256').update(b).digest();
const reject=msg=>{throw Error(msg);};
function exact(obj,fields) {
  if(!obj || typeof obj!=='object' || Array.isArray(obj) || Object.keys(obj).length!==fields.length || fields.some(k=>!Object.hasOwn(obj,k)))reject('Unexpected record fields');
}
function address(s) {
  if(encode58(decode58(s))!==s || s===SYSTEM)reject('Invalid address');
  return s;
}
function identifier(s) {
  if(typeof s!=='string'||!/^[1-9][0-9]{0,19}$/.test(s)||BigInt(s)>((1n<<64n)-1n))reject('Invalid identifier');
  return s;
}
function revision(s) {
  if(typeof s!=='string'||!/^[a-f0-9]{40}$/.test(s))reject('Invalid commit SHA');
  return s;
}
export function vaultAddress(multisig,index) {
  address(multisig);
  if(!Number.isInteger(index)||index<0||index>255)reject('Invalid vault index');
  for(let bump=255;bump>=0;bump--){
    const bytes=digest(Buffer.concat([Buffer.from('multisig'),decode58(multisig),Buffer.from('vault'),Buffer.from([index,bump]),decode58(SQUADS_PROGRAM),Buffer.from('ProgramDerivedAddress')]));
    if(!isOnCurve(bytes))return encode58(bytes);
  }
  reject('Vault derivation failed');
}
export function prepare(policy,request,context) {
  exact(policy,['schema','repositoryId','policyVersion','network','multisig','vaultIndex','maxSol']);
  exact(request,['repositoryId','pullRequest','mergeCommit','recipient','amount']);
  exact(context,['repositoryId','policyCommit']);
  if(policy.schema!=='clawd/treasury-policy/v1')reject('Unsupported policy');
  if(policy.network!=='devnet'&&policy.network!=='mainnet-beta')reject('Unsupported policy network');
  const repositoryId=identifier(policy.repositoryId);
  if(repositoryId!==identifier(context.repositoryId)||repositoryId!==identifier(request.repositoryId))reject('Repository mismatch');
  if(typeof policy.policyVersion!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(policy.policyVersion))reject('Invalid policy version');
  const pullRequest=identifier(request.pullRequest), mergeCommit=revision(request.mergeCommit), policyCommit=revision(context.policyCommit);
  const recipient=address(request.recipient), vault=vaultAddress(policy.multisig,policy.vaultIndex);
  if(recipient===vault||recipient===policy.multisig)reject('Recipient equals treasury');
  const amount=units(request.amount,9), cap=units(policy.maxSol,9);
  if(amount>cap)reject('Reward exceeds per-payment cap');
  // This stable economic key intentionally excludes recipient, amount and merge
  // SHA: changing them must not create a second payment slot for the same PR.
  // Policy upgrades also do not reset the slot. A durable reservation is external.
  const paymentId='github:'+repositoryId+':pr:'+pullRequest+':reward';
  const policyRecord={schema:policy.schema,repositoryId,policyVersion:policy.policyVersion,network:policy.network,multisig:policy.multisig,vaultIndex:policy.vaultIndex,maxLamports:cap.toString()};
  const policyDigest=digest(Buffer.from(JSON.stringify(policyRecord))).toString('hex');
  const intent={schema:'clawd/treasury-intent/v1',paymentId,repositoryId,pullRequest,mergeCommit,policyCommit,policyDigest,network:policy.network,multisig:policy.multisig,vaultIndex:policy.vaultIndex,vault,recipient,amountLamports:amount.toString()};
  const intentDigest=digest(Buffer.from(JSON.stringify(intent))).toString('hex');
  const data=Buffer.alloc(12);data.writeUInt32LE(2);data.writeBigUInt64LE(amount,4);
  const innerInstruction={programId:SYSTEM,keys:[{pubkey:vault,isSigner:true,isWritable:true},{pubkey:recipient,isSigner:false,isWritable:true}],dataBase64:data.toString('base64')};
  return {intent,intentDigest,policy:policyRecord,innerInstruction,state:'REVIEW_REQUIRED',executionAuthorized:false,proposalCreated:false,recipientOwnershipVerified:false,mergeVerified:false,policyTrustVerified:false,treasuryStateVerified:false,reservationAcquired:false};
}
function parse(path) {
  const b=readFileSync(path);if(b.length>16384)reject('Record too large');return JSON.parse(b.toString('utf8'));
}
export function main(env=process.env){
  try{
    const result=prepare(parse(env.CLAWD_POLICY_PATH),JSON.parse(env.CLAWD_REQUEST),{repositoryId:env.GITHUB_REPOSITORY_ID,policyCommit:env.CLAWD_POLICY_COMMIT});
    const value=JSON.stringify(result);
    if(/[\r\n]/.test(value))reject('Invalid output');
    appendFileSync(env.GITHUB_OUTPUT,'review-ready=true\nintent-digest='+result.intentDigest+'\nreview='+value+'\n');
    console.log('Treasury review prepared; no authorization or proposal created.');
  }catch{
    appendFileSync(env.GITHUB_OUTPUT,'review-ready=false\nintent-digest=\nreview=\n');
    console.error('Treasury review rejected. Check trusted policy, request and repository context.');process.exitCode=1;
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main();
