import { supabase } from "./supabase";
import type { GenerationJob } from "./jobTypes";

export async function getProjectJobs(projectId: string): Promise<GenerationJob[]> {
  const { data, error } = await supabase
    .from("generation_jobs")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data || []) as GenerationJob[];
}
