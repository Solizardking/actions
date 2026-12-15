import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { decode58, encode58, units, isOnCurve, associatedAddress, readInputs, plan } from './plan.mjs';
const wallet=n=>encode58(createPublicKey(createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),Buffer.alloc(32,n)]),format:'der',type:'pkcs8'})).export({format:'der',type:'spki'}).subarray(-32));
const sender=wallet(1),recipient=wallet(2),mint=wallet(3),blockhash=encode58(Buffer.alloc(32,4));
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const base={sender,recipient,token:'SOL',amount:'0.1',network:'devnet',timeout:'1000',paymentId:'repo:pr:1'};
const account=(owner,amount)=>({owner:TOKEN,data:{parsed:{type:'account',info:{mint,owner,state:'initialized',tokenAmount:{amount}}}}});
function mock({balance=1_000_000_000,tokenBalance='5000000',existing=false,mintOwner=TOKEN,fee=5000}={}) {
  const calls=[];
  const rpc=async(method,args)=>{
    calls.push(method);
    switch(method) {
      case 'getBalance':return {value:balance};
      case 'getLatestBlockhash':return {value:{blockhash,lastValidBlockHeight:100}};
      case 'getFeeForMessage':assert.ok(Buffer.from(args[0],'base64').length>0);return {value:fee};
      case 'getMinimumBalanceForRentExemption':assert.equal(args[0],165);return 2039280;
      case 'getAccountInfo':
        if(args[0]===mint)return {value:{owner:mintOwner,data:{parsed:{type:'mint',info:{isInitialized:true,decimals:6}}}}};
        if(args[0]===associatedAddress(sender,mint))return {value:account(sender,tokenBalance)};
        if(args[0]===associatedAddress(recipient,mint))return {value:existing?account(recipient,'0'):null};
    }
    throw new Error('Unexpected RPC method');
  };
  return {rpc,calls};
}
test('base58 and curve round trips',()=>{
  assert.equal(encode58(decode58(sender)),sender);
  assert.equal(encode58(Buffer.alloc(32)),'11111111111111111111111111111111');
  assert.ok(isOnCurve(decode58(sender)));
  assert.ok(!isOnCurve(decode58(associatedAddress(sender,mint))));
  assert.throws(()=>decode58('0OIl'));
  assert.throws(()=>decode58('1'));
});
test('amounts exact, bounded and positive',()=>{
  assert.equal(units('0.000000001',9),1n);
  assert.equal(units('18446744073709551615',0),18446744073709551615n);
  for(const n of ['0','-1','1e3','0.0000000001','18446744073709551616','01','1\n']) assert.throws(()=>units(n, n.includes('.')?9:0));
});
test('input injection and unsupported values rejected',()=>{
  for(const patch of [{recipient:'x\nbad'},{paymentId:'a\nb'},{network:'https://example.com'},{network:'constructor'},{timeout:'1'},{recipient:sender},{amount:'1e3'}]) assert.throws(()=>readInputs({...base,...patch}));
});
test('SOL legacy message and zero signature',async()=>{
  const {rpc,calls}=mock();
  const r=await plan(base,rpc);
  assert.equal(r.amountBaseUnits,'100000000');
  assert.equal(r.requiredLamports,'100005000');
  assert.equal(r.executionAuthorized,false);
  const wire=Buffer.from(r.unsignedTransaction,'base64'),msg=Buffer.from(r.message,'base64');
  assert.equal(wire[0],1);assert.deepEqual(wire.subarray(1,65),Buffer.alloc(64));assert.deepEqual(wire.subarray(65),msg);
  assert.deepEqual([...msg.subarray(0,4)],[1,0,1,3]);
  assert.equal(msg.readUInt32LE(msg.length-12),2);
  assert.equal(msg.readBigUInt64LE(msg.length-8),100000000n);
  assert.deepEqual(calls,['getLatestBlockhash','getFeeForMessage','getBalance']);
});
test('SPL missing ATA includes idempotent creation and rent',async()=>{
  const {rpc,calls}=mock();
  const r=await plan({...base,token:mint,amount:'2.5'},rpc);
  assert.equal(r.createAta,true);assert.equal(r.amountBaseUnits,'2500000');
  assert.equal(r.rentLamports,'2039280');assert.equal(r.requiredLamports,'2044280');
  assert.ok(calls.includes('getMinimumBalanceForRentExemption'));
  const msg=Buffer.from(r.message,'base64');
  assert.equal(msg[msg.length-10],12);assert.equal(msg.readBigUInt64LE(msg.length-9),2500000n);assert.equal(msg[msg.length-1],6);
});
test('existing ATA excludes rent',async()=>{
  const {rpc}=mock({existing:true});const r=await plan({...base,token:mint,amount:'1'},rpc);
  assert.equal(r.createAta,false);assert.equal(r.requiredLamports,'5000');
});
test('fail closed for low SOL, insufficient tokens, unsupported mint, unavailable fee',async()=>{
  for(const [input,opts] of [[base,{balance:1}],[{...base,token:mint},{tokenBalance:'0'}],[{...base,token:mint},{mintOwner:recipient}],[base,{fee:null}]]) await assert.rejects(plan(input,mock(opts).rpc));
});
test('canonical intent survives retries but does not authorize replay',async()=>{
  const a=await plan(base,mock().rpc), b=await plan({...base,amount:'0.100'},mock().rpc);
  assert.equal(a.intentDigest,b.intentDigest);
  assert.notEqual(a.intentDigest,(await plan({...base,paymentId:'repo:pr:2'},mock().rpc)).intentDigest);
});
