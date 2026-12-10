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

/** Fábrica extraída de App.tsx (claimDeviceSession); recibe el estado que usaba por cierre. */
export function makeClaimDeviceSession(deps: {
  session: any;
  profile: AccessProfile;
  deviceId: string;
  setDeviceId: React.Dispatch<React.SetStateAction<string>>;
  setDeviceBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setDeviceError: React.Dispatch<React.SetStateAction<string>>;
  setDeviceNotice: React.Dispatch<React.SetStateAction<string>>;
  setOtherDevice: React.Dispatch<React.SetStateAction<DeviceConflictInfo>>;
  setDeviceAllowed: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const { session, profile, deviceId, setDeviceId, setDeviceBusy, setDeviceError, setDeviceNotice, setOtherDevice, setDeviceAllowed } = deps;
  return async (opts?: { force?: boolean }) => {
    if (!session?.user?.id) return false;
    if (!profile?.has_access) return false;

    const force = Boolean(opts?.force);
    const nextDeviceId = deviceId || getOrCreateDeviceId();

    setDeviceId(nextDeviceId);
    setDeviceBusy(true);
    setDeviceError(null);
    setDeviceNotice(null);

    try {
      if (!force) {
        const { data: activeData, error: activeErr } = await supabase.rpc("get_active_device_session", {
          p_device_id: nextDeviceId,
        });

        if (activeErr) throw activeErr;

        const row = Array.isArray(activeData) ? activeData[0] : activeData;
        const hasOther = Boolean((row as any)?.has_other_active_device);

        if (hasOther) {
          setOtherDevice({
            active_device_label: (row as any)?.active_device_label ?? null,
            active_last_seen_at: (row as any)?.active_last_seen_at ?? null,
          });
          setDeviceAllowed(false);
          return false;
        }
      }

      const { error: claimErr } = await supabase.rpc("claim_device_session", {
        p_device_id: nextDeviceId,
        p_device_label: getDeviceLabel(),
        p_user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      });

      if (claimErr) throw claimErr;

      setOtherDevice(null);
      setDeviceAllowed(true);
      setDeviceNotice(force ? "Sesión anterior cerrada. Entraste en este dispositivo." : null);
      return true;
    } catch (e) {
      setDeviceAllowed(false);
      setDeviceError(`Device gate: ${normalizeError(e)}`);
      return false;
    } finally {
      setDeviceBusy(false);
    }
  };
}
