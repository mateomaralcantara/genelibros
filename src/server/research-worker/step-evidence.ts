// Generado desde research-worker.ts (paso EVIDENCE). Lógica sin cambios; ctx trae el estado del handler.
import { analyzeEvidence, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runEvidenceStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, release, heartbeat } = ctx;

      const sources=checkpoint.rankedSources||[];const index=Number(checkpoint.nextEvidenceIndex||0);if(index>=sources.length)return {handled:true,value:(release({...checkpoint,step:"CLAIMS"},74))};
      const source=sources[index];if(source.extractionStatus!=="EXTRACTED"&&!String(source.groundingExcerpt||"").trim())return {handled:true,value:(release({...checkpoint,step:"EVIDENCE",nextEvidenceIndex:index+1},Math.min(73,57+Math.round(((index+1)/sources.length)*16))))};
      await heartbeat();const out=await analyzeEvidence({source,questions:checkpoint.strategy?.questions||[]});const evidence=[...(checkpoint.evidence||[]),...out.evidence];
      return {handled:true,value:(release({...checkpoint,step:"EVIDENCE",nextEvidenceIndex:index+1,evidence,usage:addUsage(checkpoint.usage,out.usage),model:out.model},Math.min(73,57+Math.round(((index+1)/sources.length)*16)),{analyzed:index+1,sources:sources.length,evidence_total:evidence.length}))};
    
  return undefined;
}
