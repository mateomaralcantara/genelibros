// Generado desde research-worker.ts (paso INIT). Lógica sin cambios; ctx trae el estado del handler.
import { sourceFromManualUrl } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runInitStep(ctx: StepCtx): Promise<StepResult> {
  const { admin, job, release, checkpoint } = ctx;

      const {data:project,error}=await admin.from("projects").select("id,title").eq("id",job.project_id).eq("user_id",job.user_id).maybeSingle();if(error)throw error;if(!project)throw new Error("Proyecto no encontrado.");
      let chapterTitle:string|null=null,chapterContent:string|null=null;
      if(job.chapter_number){const {data:section}=await admin.from("sections").select("title,content,chapter_number").eq("project_id",job.project_id).eq("type","CHAPTER").eq("chapter_number",job.chapter_number).limit(1).maybeSingle();chapterTitle=section?.title||null;chapterContent=section?.content||null;}
      const manualSources=(job.manual_urls||[]).map((u:string)=>{try{return sourceFromManualUrl(u)}catch{return null}}).filter(Boolean);
      return {handled:true,value:(release({...checkpoint,step:"STRATEGY",projectTitle:project.title||"Libro",chapterTitle,chapterContent,sources:manualSources,nextQueryIndex:0,nextExtractIndex:0,nextEvidenceIndex:0},2))};
    
  return undefined;
}
