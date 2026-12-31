import assert from "node:assert/strict";

// 두 로컬 함수가 주고받는 공개 수치만 사용한다. 실제 CLI·모델·계정·파일·네트워크 접근은 없다.
// 합성 초안에 신청자 전원을 반영하는 오류를 넣어 수정 경로를 검증한다.
function validateInput({total,cancel,unit}){
  if(![total,cancel,unit].every(Number.isSafeInteger) || total<0 || cancel<0 ||
     cancel>total || unit<=0 || !Number.isSafeInteger(total*unit)){
    throw new RangeError("입력 범위 초과");
  }
}
function recompute(data) {
  validateInput(data);
  const people = data.total-data.cancel;
  return {people, amount:people*data.unit};
}
const fields=["people","amount"];
function excerpt(result){
  return Object.fromEntries(fields.map(k=>[k,result[k]]));
}
const same=(a,b)=>a.people===b.people && a.amount===b.amount;

async function actor(request){
  await new Promise(resolve=>setImmediate(resolve));
  const {role,phase,data,previous,peer}=request;
  if(phase==="initial"){
    assert.equal(peer,undefined);
    if(role==="writer"){
      return {people:data.total,amount:data.total*data.unit,privateTag:"writer-only"};
    }
    const people=data.total-data.cancel;
    return {people,amount:data.total*data.unit-data.cancel*data.unit,privateTag:"reviewer-only"};
  }
  assert.deepEqual(Object.keys(peer).sort(),["amount","people"]);
  if(phase==="revise"){
    // 검토자가 반환한 대상 인원을 적용하고 단가로 다시 계산한다.
    const amount=peer.people*data.unit;
    return {people:peer.people,amount,difference:previous.amount-amount};
  }
  assert.equal(phase,"recheck");
  return {...excerpt(previous),agrees:same(previous,peer)};
}

async function collaborate(data,options={}){
  if((options.mode??"mock")!=="mock")return {status:"BLOCKED",trace:[]};
  validateInput(data);
  const writer=options.writer??"codex";
  assert.ok(["codex","claude"].includes(writer));
  const reviewer=writer==="codex" ? "claude":"codex";
  const trace=[];
  const pending=new Set();
  let peak=0;
  async function run(role,phase,own,other){
    if(trace.length>=4)throw new RangeError("회차 예산 초과");
    const provider=role==="writer"?writer:reviewer;
    const id=trace.length+1;
    assert.ok(!pending.has(provider));
    pending.add(provider);
    peak=Math.max(peak,pending.size);
    const peer=other ? excerpt(other.result):undefined;
    const entry={id,provider,role,phase,source:other?.id??null,peer};
    trace.push(entry);
    try{
      if(options.failAt===id)throw Error("합성 실패");
      const result=await actor({role,phase,data,previous:own?.result,peer});
      if(options.wrongAgreement && phase==="initial" && role==="reviewer"){
        result.people=data.total;
        result.amount=data.total*data.unit;
      }
      entry.result=excerpt(result);
      return {id,result};
    }finally{pending.delete(provider)}
  }
  const first=await Promise.allSettled([run("writer","initial"),run("reviewer","initial")]);
  if(first.some(x=>x.status==="rejected"))return {status:"failed",trace};
  const [draft,check]=first.map(x=>x.value);
  if(options.expired)return {status:"paused",trace};
  const revised=await run("writer","revise",draft,check);
  const review=await run("reviewer","recheck",check,revised);
  const expected=recompute(data);
  const ok=review.result.agrees && same(revised.result,expected);
  return {status:ok?"completed":"waiting_decision",trace,peak,output:ok?revised.result:null};
}
function confirmFlow(run,expected){
  assert.equal(run.status,"completed");
  assert.equal(run.peak,2);
  assert.deepEqual(run.output,expected);
  assert.equal(run.trace.length,4);
  assert.deepEqual(run.trace.map(e=>e.source),[null,null,2,3]);
  for(const event of run.trace.slice(2)){
    const parent=run.trace[event.source-1];
    assert.notEqual(event.provider,parent.provider);
    assert.deepEqual(event.peer,parent.result);
    assert.ok(!Object.hasOwn(event.peer,"privateTag"));
  }
}
const a={total:10,cancel:1,unit:2_000_000};
const b={total:7,cancel:2,unit:300_000};
const demo=await collaborate(a);
confirmFlow(demo,{people:9,amount:18_000_000,difference:2_000_000});
console.log("AI-Collab | 합성 예산 A | mock | 실제 모델 호출 없음");
for(const e of demo.trace){
  console.log(`${e.id}  ${e.provider}  ${e.phase}  ${e.source ? "← "+e.source+"번 공개 결과":"독립 입력"}  ${e.result.people}명 / ${e.result.amount.toLocaleString("ko-KR")}원`);
}
const changed=await collaborate(b,{writer:"claude"});
confirmFlow(changed,{people:5,amount:1_500_000,difference:600_000});
assert.equal(changed.trace[0].provider,"claude");
const wrong=await collaborate(a,{wrongAgreement:true});
assert.equal(wrong.status,"waiting_decision");
assert.equal(wrong.output,null);
const failed=await collaborate(a,{failAt:2});
assert.equal(failed.status,"failed");
assert.equal(failed.trace.length,2);
assert.equal(failed.trace[0].result.amount,20_000_000);
const paused=await collaborate(a,{expired:true});
assert.equal(paused.status,"paused");
assert.equal(paused.trace.length,2);
assert.deepEqual(await collaborate(a,{mode:"live"}),{status:"BLOCKED",trace:[]});
console.log("PASS 6/6 | 예산 A · B/역할 교체 · 동일 오답 · 한쪽 실패 · 승인 만료 · 실제 호출 거절");
console.log("모의 함수의 동시 대기와 값 전달만 검증함. 앱·공급사·요금·설치 시험은 별도.");
