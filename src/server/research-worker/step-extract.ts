import type { ErrorLike } from "../../lib/error-like.js";
// Generado desde research-worker.ts (paso EXTRACT). Lógica sin cambios; ctx trae el estado del handler.
import { extractSource } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runExtractStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, release, heartbeat } = ctx;

      const sources=checkpoint.rankedSources||[];const index=Number(checkpoint.nextExtractIndex||0);if(index>=sources.length)return {handled:true,value:(release({...checkpoint,step:"EVIDENCE",nextEvidenceIndex:0},56))};
      await heartbeat();const updated=[...sources];try{updated[index]=await extractSource(updated[index]);}catch(error_: unknown){
        const error = error_ as ErrorLike;updated[index]={...updated[index],extractionStatus:"FAILED",extractionError:error?.message||"No se pudo extraer la fuente."};}
      return {handled:true,value:(release({...checkpoint,step:"EXTRACT",rankedSources:updated,nextExtractIndex:index+1},Math.min(55,37+Math.round(((index+1)/sources.length)*18)),{extracted:index+1,sources:sources.length,status:updated[index].extractionStatus}))};
    
  return undefined;
}
