import { ensureOutlineForProject } from "./ensure-outline";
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

/** Fábrica extraída de App.tsx (handleStartNewBook); recibe el estado que usaba por cierre. */
export function makeHandleStartNewBook(deps: {
  setIsLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  defaultChapterWords: number;
  persistProjectMeta: (proj: Project) => Promise<void>;
  upsertOneSectionFromState: (proj: Project, kind: "proposal" | "intro" | "chapter", chapterNum?: number) => Promise<void>;
  rebuildAndSnapshotMaster: (proj: Project) => Promise<string>;
  projectsRef: React.RefObject<Project[]>;
  setProjects: React.Dispatch<React.SetStateAction<Project[]>>;
  setActiveProjectId: React.Dispatch<React.SetStateAction<string>>;
  fullBookAutostartRef: React.RefObject<string>;
  setViewMode: React.Dispatch<React.SetStateAction<"plan" | "book" | "os4">>;
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
}) {
  const { setIsLoading, setError, defaultChapterWords, persistProjectMeta, upsertOneSectionFromState, rebuildAndSnapshotMaster, projectsRef, setProjects, setActiveProjectId, fullBookAutostartRef, setViewMode, setMessages } = deps;
  return async (idea: string) => {
    setIsLoading(true);
    setError(null);

    try {
      const outsiderDemo = isOutsiderDemoBrief(idea);
      const title = outsiderDemo ? "EL OUTSIDER" : extractBookTitleFromIdea(idea);
      const desiredChapterCount = outsiderDemo ? 12 : (extractDesiredChapterCountSafe(idea) ?? 12);

      // Para el esquema usamos un contexto limpio, no todas las instrucciones.
      const cleanOutlineContext =
        cleanSeedForOutlineContext(idea) ||
        title;

      const seedOutline = outsiderDemo
        ? buildOutsiderDemoOutline([], defaultChapterWords)
        : buildFallbackOutline(desiredChapterCount, idea, defaultChapterWords);
      const dbProject = await createProject({
        title,
        topic: idea,
        outline_12: seedOutline,
        continuity_pack: { chapter_count: desiredChapterCount },
      });

      const task: ComposerTask = { action: "BUILD_FULL_DOSSIER", target_length_words: 1500, active_view: "DOSSIER" };
      const seedState: Partial<ProjectState> = {
        project_id: dbProject.id,
        book_title: dbProject.title,
        book_topic: idea,
        outline_12: seedOutline,
      };

      const result = await callComposer({
        task,
        state: seedState,
        model: GEMINI_MODEL,
        isDev: import.meta.env.DEV,
        devApiKey: DEV_GEMINI_API_KEY,
        devSystemPrompt: DEV_SYSTEM_PROMPT,
      });

      const baseStub: Project = {
        id: dbProject.id,
        title: dbProject.title,
        state: normalizeProjectState(seedState as AnyRecord),
        master_document: { title: dbProject.title, text: "", chunks: [] } as any,
        dashboard: null,
        generation_progress: {} as any,
      } as any;

      let updated = processEngineResult(result as any, baseStub);

      if (outsiderDemo) {
        const demoOutline = buildOutsiderDemoOutline(
          ensureArray<any>((updated.state as any)?.outline_12, []),
          defaultChapterWords
        );
        const demoState = normalizeProjectState({
          ...(updated.state as any),
          book_title: "EL OUTSIDER",
          bookTopic: idea,
          book_topic: idea,
          outline_12: demoOutline,
          continuity_pack: {
            ...((updated.state as any)?.continuity_pack ?? {}),
            chapter_count: 12,
          },
        });
        updated = {
          ...updated,
          title: "EL OUTSIDER",
          state: demoState,
          dashboard: {
            ...((updated as any).dashboard ?? {}),
            menu_items: [
              { id: "proposal", label: "Propuesta editorial" },
              { id: "intro", label: "Introducción" },
              ...demoOutline.map((item: any) => ({
                id: `chap-${item.chapter_number}`,
                label: `Capítulo ${item.chapter_number}: ${item.chapter_title}`,
              })),
            ],
          },
        } as Project;
      }

      // ✅ Garantiza capítulos visibles siempre (N variable)
      updated = ensureOutlineForProject(
        updated,
        desiredChapterCount,
        idea,
        defaultChapterWords
      );

      // Persistimos el outline si el motor no lo devolvió o devolvió menos
      await persistProjectMeta(updated);
      await upsertOneSectionFromState(updated, "proposal");
      await upsertOneSectionFromState(updated, "intro");

      const chs = ensureArray<any>((updated.state as any).chapters, []);
      for (const c of chs) {
        const n = Number(c?.chapter_number ?? 0) || 0;
        if (n) await upsertOneSectionFromState(updated, "chapter", n);
      }

      const masterText = await rebuildAndSnapshotMaster(updated);
      const updatedWithMaster = {
        ...updated,
        master_document: { ...(updated as any).master_document, text: masterText, chunks: [{ index: 1, total: 1, text: masterText }] },
      } as Project;
      (updatedWithMaster as any).generation_progress = recomputeGenerationProgress(updatedWithMaster);

      projectsRef.current = [
        updatedWithMaster,
        ...projectsRef.current.filter((p) => p.id !== updatedWithMaster.id),
      ];
      setProjects(projectsRef.current);
      setActiveProjectId(updatedWithMaster.id);
      fullBookAutostartRef.current = updatedWithMaster.id;
      setViewMode("plan");

      const now = Date.now();
      setMessages((prev) => [
        ...prev,
        { id: `user-${now}`, role: "user", content: idea },
        { id: `ai-${now + 1}`, role: "model", content: `Expediente generado para **${updatedWithMaster.title}**.` },
      ]);
    } catch (e) {
      setError(normalizeError(e));
    } finally {
      setIsLoading(false);
    }
  };
}
