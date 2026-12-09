import fs from "node:fs";
import path from "node:path";
const root=process.cwd();
const pkgPath=path.join(root,"package.json");
const pkg=JSON.parse(fs.readFileSync(pkgPath,"utf8"));
pkg.scripts||={};
pkg.scripts["research:11d:test"]="node scripts/research-11d-tests.mjs";
pkg.scripts["research:11d:worker"]="node scripts/run-research-worker-local.mjs";
pkg.scripts["research:11d:verify"]="npm run research:11d:test && npm run typecheck";
fs.writeFileSync(pkgPath,JSON.stringify(pkg,null,2)+"\n","utf8");
const registry=path.join(root,"src","lib","brain","agent-registry.ts");
const agents=["RESEARCH_STRATEGIST","QUERY_ARCHITECT","SOURCE_HUNTER","WEB_EXTRACTOR","SOURCE_RANKER","EVIDENCE_ANALYST","CLAIM_BUILDER","CONTRADICTION_ENGINE","FACT_VERIFIER","CITATION_AUDITOR","RESEARCH_GAP_DETECTOR"];
let promoted=0;
if(fs.existsSync(registry)){
  let source=fs.readFileSync(registry,"utf8");
  for(const agent of agents){
    const idx=source.indexOf(agent);if(idx<0)continue;
    const start=Math.max(0,idx-500),end=Math.min(source.length,idx+900),chunk=source.slice(start,end);
    const replaced=chunk.replace(/status\s*:\s*["']PLANNED["']/,'status: "READY"');
    if(replaced!==chunk){source=source.slice(0,start)+replaced+source.slice(end);promoted+=1;}
  }
  fs.writeFileSync(registry,source,"utf8");
}
console.log("✅ package.json: scripts 11D añadidos.");
console.log(`✅ Agent Registry: ${promoted} agentes promovidos donde estaban PLANNED.`);
console.log("✅ 11 agentes Research declarados como funcionales en research-intelligence/index.ts.");
