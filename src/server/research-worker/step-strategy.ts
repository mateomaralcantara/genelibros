// Generado desde research-worker.ts (paso STRATEGY). Lógica sin cambios; ctx trae el estado del handler.
import { buildResearchStrategy, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runStrategyStep(ctx: StepCtx): Promise<StepResult> {
  const { heartbeat, job, checkpoint, release } = ctx;

      await heartbeat();const out=await buildResearchStrategy({topic:job.topic,objective:job.objective||"Construir un dossier verificable antes de escribir.",projectTitle:checkpoint.projectTitle,chapterTitle:checkpoint.chapterTitle,chapterContent:checkpoint.chapterContent});
      return {handled:true,value:(release({...checkpoint,step:"QUERIES",strategy:out.strategy,usage:addUsage(checkpoint.usage,out.usage),model:out.model},8))};
    
  return undefined;
}
