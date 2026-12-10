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

/** Fábrica extraída de App.tsx (generateSectionCore); recibe el estado que usaba por cierre. */
export function makeGenerateSectionCore(deps: {
  projectsRef: React.RefObject<Project[]>;
  activeProjectId: string;
  setError: React.Dispatch<React.SetStateAction<string>>;
  globalGenLockRef: React.RefObject<boolean>;
  anyGenerating: boolean;
  setSectionProgress: (projectId: string, sectionId: string, status: GenerationStatus) => void;
  requestSeqRef: React.RefObject<Record<string, number>>;
  defaultChapterWords: number;
  persistProjectMeta: (proj: Project) => Promise<void>;
  upsertOneSectionFromState: (proj: Project, kind: "proposal" | "intro" | "chapter", chapterNum?: number) => Promise<void>;
  rebuildAndSnapshotMaster: (proj: Project) => Promise<string>;
  updateProjectById: (projectId: string, updater: (p: Project) => Project) => void;
}) {
  const { projectsRef, activeProjectId, setError, globalGenLockRef, anyGenerating, setSectionProgress, requestSeqRef, defaultChapterWords, persistProjectMeta, upsertOneSectionFromState, rebuildAndSnapshotMaster, updateProjectById } = deps;
  return async (action: string, chapterNum?: number, opts?: { bypassLock?: boolean }) => {
    const proj = projectsRef.current.find((p) => p.id === activeProjectId);
    if (!proj) return false;

    setError(null);

    const bypass = Boolean(opts?.bypassLock);
    if (!bypass) {
      if (globalGenLockRef.current || anyGenerating) {
        setError("Ya hay una generación en curso. Termina esa y luego lanzas otra.");
        return false;
      }
      globalGenLockRef.current = true;
    }

    const sectionId =
      action === "GENERATE_INTRODUCTION" ? "intro"
        : action === "GENERATE_PROPOSAL" ? "proposal"
          : `chap-${chapterNum}`;

    setSectionProgress(proj.id, sectionId, "generating");

    const seq = (requestSeqRef.current[proj.id] ?? 0) + 1;
    requestSeqRef.current[proj.id] = seq;

    try {
      const st: any = proj.state as any;
      const outline = ensureArray<any>(st?.outline_12, []);
      const o = outline.find((x: any) => Number(x?.chapter_number ?? 0) === Number(chapterNum ?? 0));


const PROPOSAL_TARGET_WORDS = 2800; // >=2000 real
const INTRO_TARGET_WORDS = 1600;

const targetWords =
  action === "GENERATE_PROPOSAL"
    ? PROPOSAL_TARGET_WORDS
    : action === "GENERATE_INTRODUCTION"
      ? INTRO_TARGET_WORDS
      : action === "GENERATE_CHAPTER"
        ? (Number(o?.target_words ?? 0) || defaultChapterWords)
        : 2500;

      const task: ComposerTask = {
        action: action as any,
        chapter_number: chapterNum,
        target_length_words: targetWords,
        active_view:
          action === "GENERATE_PROPOSAL" ? "PROPOSAL"
            : action === "GENERATE_INTRODUCTION" ? "INTRODUCTION"
              : "CHAPTER",
      };

      const stateForComposer = compactStateForComposer(proj, MAX_MASTER_CHARS_TO_SEND);
      const result = await callComposer({
        task,
        state: stateForComposer,
        model: GEMINI_MODEL,
        isDev: import.meta.env.DEV,
        devApiKey: DEV_GEMINI_API_KEY,
        devSystemPrompt: DEV_SYSTEM_PROMPT,
      });

      if ((requestSeqRef.current[proj.id] ?? 0) !== seq) return false;

      let updated = processEngineResult(result as any, proj, { action, chapterNum });

      if (action === "GENERATE_CHAPTER" && import.meta.env.DEV) {
        const n = Number(chapterNum ?? 0) || 0;
        if (n > 0 && targetWords > 0) {
          updated = await autoExtendChapterDev({
            project: updated,
            chapterNum: n,
            targetWords,
            model: GEMINI_MODEL,
            devApiKey: DEV_GEMINI_API_KEY,
          });
        }
      }

      await persistProjectMeta(updated);
      if (action === "GENERATE_PROPOSAL") await upsertOneSectionFromState(updated, "proposal");
      if (action === "GENERATE_INTRODUCTION") await upsertOneSectionFromState(updated, "intro");
      if (action === "GENERATE_CHAPTER") await upsertOneSectionFromState(updated, "chapter", chapterNum);

      const masterText = await rebuildAndSnapshotMaster(updated);
      const updatedWithMaster = {
        ...updated,
        master_document: { ...(updated as any).master_document, text: masterText, chunks: [{ index: 1, total: 1, text: masterText }] },
      } as Project;

      projectsRef.current = projectsRef.current.map((p) =>
        p.id === proj.id ? updatedWithMaster : p
      );
      updateProjectById(proj.id, () => updatedWithMaster);
      setSectionProgress(proj.id, sectionId, "completed");
      return true;
    } catch (e) {
      if ((requestSeqRef.current[proj.id] ?? 0) !== seq) return false;
      setError(`Error: ${normalizeError(e)}`);
      setSectionProgress(proj.id, sectionId, "error");
      return false;
    } finally {
      if (!bypass) globalGenLockRef.current = false;
    }
  };
}
