import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

// AI-Collab v1.1 · 독립된 참조 규칙. 파일, 네트워크, 인증 저장소, CLI 접근 없음.
// 모든 입력은 합성 예시다. 이 스크립트는 앱을 가져오거나 공급사 응답을 재생하지 않는다.
let passed = 0;
function test(label, run) {
  try {
    run();
    console.log(`PASS ${String(++passed).padStart(2,"0")}  ${label}`);
  } catch(error) {
    console.error("FAIL",label);
    throw error;
  }
}
console.log(`AI-Collab / reference only / ${process.version} / ${process.platform} ${process.arch}`);

// 1. 실행 가능성과 인증·비용 증거를 분리한다. 모든 값은 가상 관측치다.
// 이 판정은 로컬 동작만 반환한다. live 잠금은 진단값으로 해제할 수 없다.
const proofs = ["permitted","isolated","planConfirmed","creditsBlocked","fallbackBlocked","toolScope","identityFresh"];
const favorable = Object.fromEntries(proofs.map(k => [k,true]));
const known = x => typeof x === "string" && x.trim().length>0;
const acceptable = s => known(s) && Buffer.byteLength(s,"utf8")<=4096 &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s);
function evaluate(mode, p={}) {
  const reasons=proofs.filter(k=>p[k]!==true);
  const local = action=>({action,external:false,reasons});
  if (mode==="mock") return local("SIMULATE");
  if (mode==="handoff" && p.userRequested===true && p.reviewed===true && p.scopeMatches===true
      && p.noKnownCostRisk===true && acceptable(p.excerpt)) return local("PREVIEW_TEXT");
  return local("BLOCKED");
}
test("모의 모드에서는 합성 입력만 처리",()=>assert.equal(evaluate("mock").action,"SIMULATE"));
test("알 수 없는 모드는 차단",()=>assert.equal(evaluate("other",favorable).action,"BLOCKED"));
test("모든 관측치가 양호해도 자동 실행 잠금",()=>assert.deepEqual(evaluate("live",favorable),{action:"BLOCKED",external:false,reasons:[]}));
for(const [k,label] of Object.entries({
  permitted:"제품 이용 범위 미확인", isolated:"작업공간 격리 불명", planConfirmed:"로그인 성공이나 구독 경로 불명",
  creditsBlocked:"자동 충전 해제 후 잔여 크레딧 차감 가능", fallbackBlocked:"다른 청구 인증으로 전환 가능",
  toolScope:"도구 권한 불명",identityFresh:"중간에 사용 계정 변경"
})) test(label,()=>{
  for(const state of [false,undefined,"unknown",1]){
    const decision=evaluate("live",{...favorable,[k]:state});
    assert.deepEqual(decision,{action:"BLOCKED",external:false,reasons:[k]});
  }
});
const sample={userRequested:true,reviewed:true,scopeMatches:true,noKnownCostRisk:true,excerpt:"신청 10명 중 1명 취소"};
test("사용자 확인 후 로컬 텍스트 미리보기만 제공",()=>assert.deepEqual(evaluate("handoff",sample),{action:"PREVIEW_TEXT",external:false,reasons:proofs}));
for(const [k,value,label] of [
  ["userRequested",false,"자동 발행"],["reviewed",false,"미확인 발췌문"],["scopeMatches",false,"다른 수신자"],
  ["noKnownCostRisk",false,"알려진 비용 위험"],["excerpt","가".repeat(1400),"시험용 4096바이트 상한 초과"],
  ["excerpt","내용\u0000끝","제어 문자"],["excerpt","  ","빈 발췌문"]
]) test(`인계 보류 · ${label}`,()=>assert.equal(evaluate("handoff",{...sample,[k]:value}).action,"BLOCKED"));

// 2. 한 작업의 앱 단계 시도만 집계한다. 외부 호출 수나 과금량 계산식이 아니다.
function plan(workflow,rounds){
  if(workflow==="parallel" && rounds===0)return 2;
  if(["cross","consensus"].includes(workflow) && [1,2].includes(rounds))return 2+2*rounds;
  throw new RangeError("invalid plan");
}
function reserve(ledger,id){
  assert.ok(known(id) && [2,4,6].includes(ledger.limit));
  if(ledger.ids.includes(id))return ledger;
  if(ledger.paused || ledger.ids.length>=ledger.limit) throw new RangeError("stopped");
  return {...ledger,ids:[...ledger.ids,id]};
}
const canStartRound = s=>!s.paused && s.limit-s.ids.length>=2;
test("병렬 두 단계",()=>assert.equal(plan("parallel",0),2));
test("교차 검토와 의견 조율 각 1회 4건, 2회 6건",()=>{for(const w of ["cross","consensus"]){assert.equal(plan(w,1),4);assert.equal(plan(w,2),6)}});
test("회차 오류와 상한 초과 차단",()=>{for(const r of [3,0,-1,1.5,"1"])assert.throws(()=>plan("cross",r),RangeError);assert.throws(()=>plan("parallel",1),RangeError)});
const seed = {ids:[],limit:plan("cross",2),paused:false};
const afterFailure=["draft","review-failed","review-retry","revise","rereview"].reduce(reserve,seed);
test("실패와 사용자가 선택한 새 시도 모두 집계",()=>assert.equal(afterFailure.ids.length,5));
test("기존 전달문 재조회는 새 시도가 아님",()=>assert.equal(reserve(afterFailure,"rereview"),afterFailure));
test("한 건만 남으면 새 회차 금지",()=>{assert.ok(canStartRound(seed));assert.ok(!canStartRound(afterFailure))});
test("복원 시에도 다섯 건 유지, 자동 재개 차단",()=>{
  const recovered={...JSON.parse(JSON.stringify(afterFailure)),paused:true};
  assert.equal(recovered.ids.length,5);assert.throws(()=>reserve(recovered,"retry"),RangeError);
});
test("일곱 번째 시도 거부",()=>assert.throws(()=>reserve(reserve(afterFailure,"authorized-retry"),"extra"),RangeError));

// 3. 승인 범위를 통째로 비교한다. 실제 제품에서는 승인 소비와 실행 의도를 원자적으로 저장한다.
const scope = {project:"p",task:"t",revision:1,role:"author",recipient:"A",attempt:"x",action:"save-copy",target:"result.md",content:"합성 예제"};
function oneShot(approved,expiry){
  const snapshot=structuredClone(approved);
  let consumed=false;
  return (candidate,now)=>{
    if(consumed || !Number.isSafeInteger(now) || now<0 || now>=expiry || !isDeepStrictEqual(candidate,snapshot))return false;
    consumed=true;return true;
  };
}
test("같은 승인 재사용 거부",()=>{const allow=oneShot(scope,5);assert.ok(allow({...scope},1));assert.ok(!allow(scope,2))});
test("만료 시각부터 승인 무효",()=>assert.ok(!oneShot(scope,5)(scope,5)));
test("프로젝트·작업·버전·역할·대상·시도·동작·파일·내용 변경 시 각각 새 승인 필요",()=>{
  for(const k of Object.keys(scope))assert.ok(!oneShot(scope,5)({...scope,[k]:"changed"},1));
});

// 4. 원자료 검산. 사람이 확인한 승인 문서가 없으면 자동 결정하지 않는다.
function budget(total,cancel,unit){
  if(![total,cancel,unit].every(Number.isSafeInteger) || total<0 || cancel<0 || cancel>total || unit<=0)throw new RangeError("invalid input");
  const people=total-cancel, amount=people*unit;
  if(!Number.isSafeInteger(amount))throw new RangeError("overflow");
  return {people,amount};
}
const a=budget(10,1,2_000_000);
test("A · 신청 10명, 취소 1명",()=>assert.deepEqual(a,{people:9,amount:18_000_000}));
test("B · 입력과 단가 변경",()=>assert.deepEqual(budget(7,2,300_000),{people:5,amount:1_500_000}));
test("전원 취소",()=>assert.deepEqual(budget(7,7,300_000),{people:0,amount:0}));
test("두 AI가 같은 오답을 내도 검산 실패",()=>assert.equal([20_000_000,20_000_000].every(v=>v===a.amount),false));
test("음수·소수·과다 취소·비정상 단가·정수 범위 초과 거부",()=>{
  for(const args of [[-1,0,1],[1,-1,1],[1.5,0,1],[2,3,1],[1,0,0],[1,0,1.5],[2,0,Number.MAX_SAFE_INTEGER],[NaN,0,1]])assert.throws(()=>budget(...args),RangeError);
});
function resolveNotice({approved,sameScope,supersedes,due,titleDue,bodyDue}) {
  if([approved,sameScope,supersedes].some(x=>x!==true)||!known(due))return "NEEDS_DECISION";
  return titleDue===due && bodyDue===due ? "TEXT_VERIFIED" : "NEEDS_REVISION";
}
const notice={approved:true,sameScope:true,supersedes:true,due:"03-19",titleDue:"03-19",bodyDue:"03-19"};
test("동일 범위 승인 변경 공지의 본문·제목 기한 일치",()=>assert.equal(resolveNotice(notice),"TEXT_VERIFIED"));
test("승인·범위·대체 관계 중 하나라도 불명확하면 보류",()=>{for(const k of ["approved","sameScope","supersedes"])assert.equal(resolveNotice({...notice,[k]:undefined}),"NEEDS_DECISION")});
test("기존 3월 12일 기한이 제목 또는 본문에 남은 경우",()=>{for(const k of ["bodyDue","titleDue"])assert.equal(resolveNotice({...notice,[k]:"03-12"}),"NEEDS_REVISION")});

// 5. 공통 합성 사건 전용이다. 실제 CLI의 필드명이나 종료 규격으로 사용하지 않는다.
function parse(chunks, exitCode=0, canceled=false){
  const decode=new TextDecoder("utf-8",{fatal:true});
  let data="",size=0;
  try {
    for(const bytes of chunks){
      size+=bytes.length;
      if(size>4194304)return null;
      data+=decode.decode(bytes,{stream:true});
    }
    data+=decode.decode();
    const events=data.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
    if(canceled || exitCode!==0 || events.length<2 || events.some(x=>x.attempt!==scope.attempt))return null;
    if(events.at(-1).kind!=="ok" || events.at(-2).kind!=="final" || !acceptable(events.at(-2).text))return null;
    if(events.slice(0,-2).some(x=>x.kind!=="delta"))return null;
    return events.at(-2).text;
  }catch{return null}
}
const lines=(...kinds)=>Buffer.from(kinds.map(kind=>JSON.stringify({attempt:"x",kind,text:"검토 완료"})).join("\n"));
const stream=lines("delta","final","ok");
test("한글 바이트 분할·마지막 개행 누락",()=>assert.equal(parse(Array.from(stream,b=>Buffer.of(b))),"검토 완료"));
test("CRLF와 마지막 개행",()=>assert.equal(parse([Buffer.from(stream.toString().replaceAll("\n","\r\n")+"\r\n")]),"검토 완료"));
test("손상된 UTF-8 또는 자료 형식 거부",()=>{for(const buf of [Buffer.of(255),Buffer.from("not JSON")])assert.equal(parse([buf,stream]),null)});
test("오류 후 성공·중복 최종 응답·중복 종료·미지원 종료·최종 결과 누락 거부",()=>{
  for(const b of [lines("error","final","ok"),lines("final","final","ok"),lines("final","ok","ok"),lines("final","other"),lines("delta","ok"),lines("final")])assert.equal(parse([b]),null)
});
test("오류 종료 또는 취소 후 늦은 성공 거부",()=>{assert.equal(parse([stream],1),null);assert.equal(parse([stream],0,true),null)});
test("다른 시도에서 온 결과 제외",()=>assert.equal(parse([Buffer.from(stream.toString().replace('"x"','"y"'))]),null));
test("합성 스트림 4MiB 초과 시 확정 금지",()=>assert.equal(parse([Buffer.alloc(4194305)]),null));
console.log(`${passed} passed / local synthetic cases only / live integration NOT_RUN`);
