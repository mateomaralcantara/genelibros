import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Project, ChatMessage, ProjectState } from "../../../types";
import TableOfContents from "../../../components/TableOfContents";
import ChatInterface from "../../../components/ChatInterface";
import BookViewer from "../../../components/BookViewer";
import GenerationDashboard from "../../../components/GenerationDashboard";
import AutonomousPublishingOS from "../../../components/AutonomousPublishingOS";
import { PenSquareIcon, RocketIcon, BookOpenIcon } from "../../../components/Icons";
import { supabase } from "../supabase";
import {
  getSession,
  listProjects,
  createProject,
  getProjectFull,
  upsertSection,
  insertSectionVersion,
  buildMasterServer,
  insertMasterSnapshot,
  updateProject,
  deleteProject,
  getUserSettings,
  upsertUserSettings,
} from "../../data/repo";
import {
  AnyRecord,
  GenerationStatus,
  GenerationProgress,
  ensureArray,
  ensureString,
  buildOutsiderDemoOutline,
  normalizeError,
  normalizeProjectState,
  compactStateForComposer,
  mapDbFullToProject,
  buildMasterFromState,
  recomputeGenerationProgress,
  processEngineResult,
} from "../editor";
import { callComposer, autoExtendChapterDev } from "../gemini";
import type { ComposerTask } from "../types.local";
import { AuthScreen, AuthMode } from "../../../components/AuthGate";
import { DEVICE_STORAGE_KEY, IDLE_TIMEOUT_MS, HEARTBEAT_MS, DeviceConflictInfo, getOrCreateDeviceId, getDeviceLabel, DeviceSessionScreen } from "../../../components/DeviceSessionScreen";
import { AccessProcessingScreen } from "../../../components/AccessProcessingScreen";
import { AccessProfile, AccessRequest, clampInt, stripChapterPrefix, extractBookTitleFromIdea, cleanSeedForOutlineContext, extractDesiredChapterCountSafe, isOutsiderDemoBrief, buildFallbackOutline, normalizeOutlineTitles } from "./outline-helpers";
import { BUILD_TAG, GEMINI_MODEL, DEV_GEMINI_API_KEY, MAX_MASTER_CHARS_TO_SEND, DEV_SYSTEM_PROMPT, initialWelcomeMessage } from "./dev-config";

/** Fábrica extraída de App.tsx (refreshApprovalStatus); recibe el estado que usaba por cierre. */
export function makeRefreshApprovalStatus(deps: {
  session: any;
  setGateBusy: React.Dispatch<React.SetStateAction<boolean>>;
  fullName: string;
  phone: string;
  setProfile: React.Dispatch<React.SetStateAction<AccessProfile>>;
  setRequest: React.Dispatch<React.SetStateAction<AccessRequest>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
}) {
  const { session, setGateBusy, fullName, phone, setProfile, setRequest, setError } = deps;
  return async () => {
    const uid = session?.user?.id ?? null;
    const em = session?.user?.email ?? "";
    if (!uid) return;

    setGateBusy(true);
    try {
      // IMPORTANTE:
      // El cliente NO debe hacer upsert con has_access:false cuando el profile ya existe.
      // Si lo hace, puede pisar o bloquear una aprobación manual.
      let { data: pData, error: pErr } = await supabase
        .from("profiles")
        .select("email,has_access,full_name,phone")
        .eq("user_id", uid)
        .maybeSingle();

      if (pErr) throw pErr;

      if (!pData) {
        const { error: insertProfileErr } = await supabase.from("profiles").insert({
          user_id: uid,
          email: em,
          full_name: fullName.trim() || null,
          phone: phone.trim() || null,
          // NO mandamos has_access desde el cliente.
          // La DB lo deja en false por default y solo el admin/backend lo cambia a true.
        });

        if (insertProfileErr) throw insertProfileErr;

        const refreshed = await supabase
          .from("profiles")
          .select("email,has_access,full_name,phone")
          .eq("user_id", uid)
          .maybeSingle();

        if (refreshed.error) throw refreshed.error;
        pData = refreshed.data;
      } else {
        const profilePatch: Record<string, string | null> = {};

        if (em && em !== (pData as any).email) profilePatch.email = em;
        if (fullName.trim() && fullName.trim() !== ((pData as any).full_name ?? "")) profilePatch.full_name = fullName.trim();
        if (phone.trim() && phone.trim() !== ((pData as any).phone ?? "")) profilePatch.phone = phone.trim();

        if (Object.keys(profilePatch).length > 0) {
          const { error: updateProfileErr } = await supabase
            .from("profiles")
            .update(profilePatch)
            .eq("user_id", uid);

          if (updateProfileErr) throw updateProfileErr;

          const refreshed = await supabase
            .from("profiles")
            .select("email,has_access,full_name,phone")
            .eq("user_id", uid)
            .maybeSingle();

          if (refreshed.error) throw refreshed.error;
          pData = refreshed.data;
        }
      }

      const hasAccess = Boolean((pData as any)?.has_access);

      setProfile({
        email: ensureString((pData as any)?.email, em),
        has_access: hasAccess,
        full_name: (pData as any)?.full_name ?? null,
        phone: (pData as any)?.phone ?? null,
      });

      const { data: rData, error: rErr } = await supabase
        .from("access_requests")
        .select("id,status,created_at")
        .eq("user_id", uid)
        .order("created_at", { ascending: false })
        .limit(1);

      if (rErr) throw rErr;

      if (!rData?.[0] && !hasAccess) {
        const { error: insertRequestErr } = await supabase.from("access_requests").insert({
          user_id: uid,
          email: em,
          full_name: fullName.trim() || ((pData as any)?.full_name ?? null),
          phone: phone.trim() || ((pData as any)?.phone ?? null),
          status: "PENDING",
        });

        if (insertRequestErr) throw insertRequestErr;

        const { data: r2, error: r2Err } = await supabase
          .from("access_requests")
          .select("id,status,created_at")
          .eq("user_id", uid)
          .order("created_at", { ascending: false })
          .limit(1);

        if (r2Err) throw r2Err;
        setRequest((r2?.[0] ?? null) as any);
      } else {
        setRequest((rData?.[0] ?? null) as any);
      }
    } catch (e) {
      setError(`Setup gate (profiles/access_requests): ${normalizeError(e)}`);
      setProfile({ email: session?.user?.email ?? "", has_access: false });
    } finally {
      setGateBusy(false);
    }
  };
}
