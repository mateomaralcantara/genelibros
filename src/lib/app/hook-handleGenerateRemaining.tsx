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

/** Fábrica extraída de App.tsx (handleGenerateRemaining); recibe el estado que usaba por cierre. */
export function makeHandleGenerateRemaining(deps: {
  globalGenLockRef: React.RefObject<boolean>;
  anyGenerating: boolean;
  setIsLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  projectsRef: React.RefObject<Project[]>;
  activeProjectId: string;
  generateSectionCore: (action: string, chapterNum?: number, opts?: { bypassLock?: boolean; }) => Promise<boolean>;
}) {
  const { globalGenLockRef, anyGenerating, setIsLoading, setError, projectsRef, activeProjectId, generateSectionCore } = deps;
  return async () => {
    if (globalGenLockRef.current || anyGenerating) return;
    globalGenLockRef.current = true;

    setIsLoading(true);
    setError(null);

    const getFresh = () => projectsRef.current.find((p) => p.id === activeProjectId);

    const getChapterNumbers = (project: Project): number[] => {
      const numbers = new Set<number>();
      const state: any = (project as any)?.state ?? {};

      for (const item of ensureArray<any>(state?.outline_12, [])) {
        const n = Number(item?.chapter_number ?? 0) || 0;
        if (n > 0) numbers.add(n);
      }

      for (const chapter of ensureArray<any>(state?.chapters, [])) {
        const n = Number(chapter?.chapter_number ?? 0) || 0;
        if (n > 0) numbers.add(n);
      }

      const progress = (((project as any)?.generation_progress ?? state?.generation_progress ?? {}) as AnyRecord) || {};
      for (const key of Object.keys(progress)) {
        const match = /^chap-(\d+)$/.exec(key);
        const n = Number(match?.[1] ?? 0) || 0;
        if (n > 0) numbers.add(n);
      }

      const chapterCountHint = Number(
        state?.continuity_pack?.chapter_count ??
        (project as any)?.continuity_pack?.chapter_count ??
        0
      ) || 0;

      for (let n = 1; n <= chapterCountHint; n += 1) numbers.add(n);

      return Array.from(numbers).sort((a, b) => a - b);
    };

    const isChapterCompleted = (project: Project, chapterNumber: number): boolean => {
      const state: any = (project as any)?.state ?? {};
      const key = `chap-${chapterNumber}`;
      const progress = (((project as any)?.generation_progress ?? state?.generation_progress ?? {}) as AnyRecord) || {};

      if (String(progress?.[key] ?? "").toLowerCase() === "completed") return true;

      const chapter = ensureArray<any>(state?.chapters, []).find(
        (item: any) => Number(item?.chapter_number ?? 0) === chapterNumber
      );

      return (
        ensureString(chapter?.status, "").toUpperCase() === "COMPLETED" &&
        ensureString(chapter?.text, "").trim().length > 0
      );
    };

    const runWithRetry = async (
      action: string,
      chapterNum: number | undefined,
      label: string
    ): Promise<boolean> => {
      const maxAttempts = 2;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const ok = await generateSectionCore(action, chapterNum, { bypassLock: true });
        if (ok) return true;

        if (attempt < maxAttempts) {
          console.warn(`[GENELIBROS 10/10] Reintentando ${label} (${attempt + 1}/${maxAttempts})`);
          await new Promise<void>((resolve) => window.setTimeout(resolve, 700 * attempt));
        }
      }

      console.error(`[GENELIBROS 10/10] Falló definitivamente: ${label}`);
      return false;
    };

    try {
      let current = getFresh();
      if (!current) return;

      console.log("[GENELIBROS 10/10] FULL BOOK QUEUE START", { projectId: current.id });

      if (ensureString((current.state as any)?.proposal?.status, "PENDING") !== "COMPLETED") {
        const ok = await runWithRetry("GENERATE_PROPOSAL", undefined, "propuesta");
        if (!ok) {
          setError("No se pudo completar la propuesta editorial. Pulsa Autogenerar todo para reanudar.");
          return;
        }
      }

      current = getFresh();
      if (!current) return;

      if (ensureString((current.state as any)?.introduction?.status, "PENDING") !== "COMPLETED") {
        const ok = await runWithRetry("GENERATE_INTRODUCTION", undefined, "introducción");
        if (!ok) {
          setError("No se pudo completar la introducción. Pulsa Autogenerar todo para reanudar.");
          return;
        }
      }

      current = getFresh();
      if (!current) return;

      const chapterNumbers = getChapterNumbers(current);
      const failed = new Set<number>();

      for (const chapterNumber of chapterNumbers) {
        current = getFresh();
        if (!current) break;

        if (isChapterCompleted(current, chapterNumber)) continue;

        const ok = await runWithRetry("GENERATE_CHAPTER", chapterNumber, `capítulo ${chapterNumber}`);
        if (!ok) failed.add(chapterNumber);
      }

      current = getFresh();
      if (!current) return;

      const missing = chapterNumbers.filter(
        (chapterNumber) => !isChapterCompleted(current as Project, chapterNumber)
      );
      const proposalReady =
        ensureString((current.state as any)?.proposal?.status, "PENDING") === "COMPLETED";
      const introReady =
        ensureString((current.state as any)?.introduction?.status, "PENDING") === "COMPLETED";

      if (!proposalReady || !introReady || missing.length > 0 || failed.size > 0) {
        const unresolved = Array.from(new Set([...missing, ...failed])).sort((a, b) => a - b);
        setError(
          unresolved.length
            ? `Libro incompleto. Faltan capítulos: ${unresolved.join(", ")}. Pulsa Autogenerar todo para reanudar.`
            : "Libro incompleto. Pulsa Autogenerar todo para reanudar."
        );
        return;
      }

      console.log("[GENELIBROS 10/10] LIBRO TERMINADO", {
        projectId: current.id,
        chapters: chapterNumbers.length,
      });
      setError(null);
    } finally {
      setIsLoading(false);
      globalGenLockRef.current = false;
    }
  };
}
