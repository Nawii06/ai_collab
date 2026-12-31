import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";

const root=new URL("../",import.meta.url);
const read=path=>readFileSync(new URL(path,root),"utf8");
const docs="ACCOUNT_POLICY AGENTS ARCHITECTURE CHANGELOG CLAUDE DEVELOPMENT_PLAN ISSUES PROGRESS PROJECT REQUIREMENTS SECURITY TEST_PLAN UI_DESIGN".split(" ").map(n=>n+".md");
const prompts="00-resume 01-environment 02-cli 03-ui 04-collaboration 05-tools 06-release 07-qualification 08-autonomy".split(" ").map(n=>"prompts/"+n+".md");
const refs="Anthropic Evidence GapAudit OpenAI ResearchGate Review Screens Sources TestCatalog".split(" ").map(n=>"reference/"+n+".md");
let local=0;
for(const n of ["README.md",...docs,...prompts,...refs]){
  const text=read(n);
  assert.ok(text.startsWith("# ")&&!text.includes("\uFFFD"),n);
  if(!refs.includes(n))assert.doesNotMatch(text,/review-v11[/\\]|work[/\\]kit-v12|C:\\Users\\/i,n);
  if(prompts.includes(n))assert.match(text,/^> .{20,}/m,n);
  for(const [,href] of text.matchAll(/\]\(([^)\n]+)\)/g)){
    if(href.startsWith("https://")||href.startsWith("#"))continue;
    const dest=new URL(href,new URL(n,root));
    assert.ok(dest.href.startsWith(root.href) && existsSync(dest),n+" → "+href);
    local++;
  }
}
const ids=(s,p)=>Array.from(s.matchAll(p),x=>x[1]);
const pad=n=>String(n).padStart(2,"0");
const numbers=(p,count)=>Array.from({length:count},(_,i)=>p+pad(i+1));
assert.deepEqual(ids(read("REQUIREMENTS.md"),/^\| (R\d\d) \|/gm),numbers("R",23));
const tests=ids(read("reference/TestCatalog.md"),/^\| ((?:D|OA-|AC-)\d\d) \|/gm);
assert.deepEqual(tests,[...numbers("D",15),...numbers("OA-",20),...numbers("AC-",18)]);
const plan=read("TEST_PLAN.md");
const all=prompts.map(n=>read(n)).join("\n");
for(const [i,suffix] of ["ABC","ABL","ABC","ABCL","ABC","ABCL","AOC","ABCD"].entries()){
  for(const c of suffix){
    const id="T"+pad(i+1)+"-"+c;
    assert.ok(plan.includes(id),id+" in TEST_PLAN");
    assert.ok(all.includes(id),id+" in prompts");
  }
}
for(const id of numbers("",60)){
  const path="screens/"+id+".png";
  assert.ok(read("reference/Screens.md").includes("("+path+")"),path);
  assert.equal(readFileSync(new URL("reference/"+path,root)).subarray(0,8).toString("hex"),"89504e470d0a1a0a");
}
console.log(`PASS | 기준서 ${docs.length}종 · 프롬프트 ${prompts.length}종 · 내부 링크 ${local}개 · 시안 60개`);
console.log(`PASS | 요구사항 23개 · 단계 시험 ID 27개 · 보완 시험 ID ${tests.length}개. 문서 구조만 검사함.`);
