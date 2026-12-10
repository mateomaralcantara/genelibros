// App.tsx
// ✅ Refactor "así": App pequeño, helpers en src/lib/editor.ts y src/lib/gemini.ts, UI auth en src/components/AuthGate.tsx
// Mantiene TODO: Supabase-first + aprobación manual + generación 1 a la vez + targets globales + turbo capítulos DEV.

import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Project, ChatMessage, ProjectState } from "./types";

import TableOfContents from "./components/TableOfContents";
import ChatInterface from "./components/ChatInterface";
import BookViewer from "./components/BookViewer";
import GenerationDashboard from "./components/GenerationDashboard";
import AutonomousPublishingOS from "./components/AutonomousPublishingOS";
import { PenSquareIcon, RocketIcon, BookOpenIcon } from "./components/Icons";

import { supabase } from "./src/lib/supabase";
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
} from "./src/data/repo";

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
} from "./src/lib/editor";

import { callComposer, autoExtendChapterDev } from "./src/lib/gemini";
import type { ComposerTask } from "./src/lib/types.local";
import { AuthScreen, AuthMode } from "./components/AuthGate";
import { DEVICE_STORAGE_KEY, IDLE_TIMEOUT_MS, HEARTBEAT_MS, DeviceConflictInfo, getOrCreateDeviceId, getDeviceLabel, DeviceSessionScreen } from "./components/DeviceSessionScreen";
import { AccessProcessingScreen } from "./components/AccessProcessingScreen";
import { AccessProfile, AccessRequest, clampInt, stripChapterPrefix, extractBookTitleFromIdea, cleanSeedForOutlineContext, extractDesiredChapterCountSafe, isOutsiderDemoBrief, buildFallbackOutline, normalizeOutlineTitles } from "./src/lib/app/outline-helpers";
import { BUILD_TAG, GEMINI_MODEL, DEV_GEMINI_API_KEY, MAX_MASTER_CHARS_TO_SEND, DEV_SYSTEM_PROMPT, initialWelcomeMessage } from "./src/lib/app/dev-config";
import { makeRefreshApprovalStatus } from "./src/lib/app/hook-refreshApprovalStatus";
import { makeClaimDeviceSession } from "./src/lib/app/hook-claimDeviceSession";
import { makeHandleStartNewBook } from "./src/lib/app/hook-handleStartNewBook";
import { makeGenerateSectionCore } from "./src/lib/app/hook-generateSectionCore";
import { makeHandleGenerateRemaining } from "./src/lib/app/hook-handleGenerateRemaining";


const App: React.FC = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([initialWelcomeMessage]);
  const [isLoading, setIsLoading] = useState(false);
  const [viewMode, setViewMode] = useState<"plan" | "book" | "os4">("plan");
  const [error, setError] = useState<string | null>(null);
  const [autostartSignal, setAutostartSignal] = useState(0);

  // auth
  const [session, setSession] = useState<any>(null);
  const [authMode, setAuthMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // intake (signup)
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");

  const [authBusy, setAuthBusy] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // approval gate
  const [profile, setProfile] = useState<AccessProfile | null>(null);
  const [request, setRequest] = useState<AccessRequest | null>(null);
  const [gateBusy, setGateBusy] = useState(false);

  // device/session gate
  const [deviceId, setDeviceId] = useState("");
  const [deviceAllowed, setDeviceAllowed] = useState(false);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [otherDevice, setOtherDevice] = useState<DeviceConflictInfo | null>(null);

  // global chapter setting
  const [defaultChapterWords, setDefaultChapterWords] = useState<number>(3000);
  const [savingSettings, setSavingSettings] = useState(false);

  // refs
  const projectsRef = useRef<Project[]>(projects);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const deviceAutoClaimAttemptedRef = useRef(false);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  // single-flight generation
  const globalGenLockRef = useRef(false);
  // GENELIBROS_V14_3_FULL_BOOK_AUTOSTART
  // Proyecto recién creado que debe disparar la generación completa una sola vez.
  const fullBookAutostartRef = useRef<string | null>(null);
  const requestSeqRef = useRef<Record<string, number>>({});

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  const anyGenerating = useMemo(() => {
    for (const p of projects) {
      const gp: GenerationProgress = ((p as any).generation_progress as any) || {};
      if (Object.values(gp).some((v) => v === "generating")) return true;
    }
    return false;
  }, [projects]);

  const updateProjectById = useCallback((projectId: string, updater: (p: Project) => Project) => {
    const apply = (list: Project[]) => list.map((p) => (p.id === projectId ? updater(p) : p));

    // ✅ Blindaje anti-estado viejo:
    // React puede tardar en reflejar setProjects durante generaciones en cadena.
    // Mantener projectsRef.current sincronizado evita que "Generar restantes"
    // use una versión vieja del proyecto y parezca borrar capítulos previos.
    projectsRef.current = apply(projectsRef.current);

    const run = () =>
      setProjects((prev) => {
        const next = apply(prev);
        projectsRef.current = next;
        return next;
      });

    if (typeof startTransition === "function") startTransition(run);
    else run();
  }, []);

  const setSectionProgress = useCallback(
    (projectId: string, sectionId: string, status: GenerationStatus) => {
      updateProjectById(projectId, (p) => ({
        ...p,
        generation_progress: { ...(((p as any).generation_progress as AnyRecord) || {}), [sectionId]: status } as any,
      }));
    },
    [updateProjectById]
  );

  /* -------------------------- session sync -------------------------- */

  useEffect(() => {
    (async () => {
      try {
        const s = await getSession();
        setSession(s);
      } catch (e) {
        setError(normalizeError(e));
      }
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);

      if (!newSession) {
        setProfile(null);
        setRequest(null);
        deviceAutoClaimAttemptedRef.current = false;
        setDeviceAllowed(false);
        setDeviceBusy(false);
        setDeviceNotice(null);
        setDeviceError(null);
        setOtherDevice(null);
        projectsRef.current = [];
        setProjects([]);
        setActiveProjectId(null);
        setMessages([initialWelcomeMessage]);
        setError(null);
        setAuthNotice(null);
      }
    });

    return () => {
      sub?.subscription?.unsubscribe();
    };
  }, []);

  /* -------------------------- approval gate -------------------------- */

  const refreshApprovalStatus = useCallback(makeRefreshApprovalStatus({ session, setGateBusy, fullName, phone, setProfile, setRequest, setError }), [fullName, phone, session?.user?.email, session?.user?.id]);

  useEffect(() => {
    if (!session) return;
    refreshApprovalStatus().catch((e) => setError(normalizeError(e)));
  }, [session, refreshApprovalStatus]);

  /* -------------------------- load user settings when approved -------------------------- */

  useEffect(() => {
    if (!session) return;
    if (!profile?.has_access) return;
    (async () => {
      try {
        const s = await getUserSettings();
        const v = Number((s as any)?.default_chapter_words ?? 3000) || 3000;
        setDefaultChapterWords(Math.max(500, Math.min(20000, v)));
      } catch {
        setDefaultChapterWords(3000);
      }
    })();
  }, [profile?.has_access, session]);

  /* -------------------------- projects loading (approved only) -------------------------- */

  const hydrateProject = useCallback(async (projectId: string) => {
    const { project, sections, masterLatest } = await getProjectFull(projectId);
    const full = mapDbFullToProject(project, sections, masterLatest);

    // Migración idempotente de proyectos legacy: el dashboard debe mostrar y
    // guardar el índice canónico, no volver a reconstruirlo desde el prompt.
    const legacyRepair = (full as any).__legacyRepair;
    if (legacyRepair) {
      await updateProject(projectId, {
        title: legacyRepair.title,
        topic: legacyRepair.topic,
        dossier: (full as any).dashboard ?? {},
        outline_12: legacyRepair.outline_12,
        continuity_pack: legacyRepair.continuity_pack,
      });

      const repairedChapters = ensureArray<any>((full as any).state?.chapters, []);
      for (const chapter of repairedChapters) {
        const n = Number(chapter?.chapter_number ?? 0) || 0;
        if (!n) continue;
        await upsertSection({
          project_id: projectId,
          type: "CHAPTER",
          chapter_number: n,
          title: ensureString(chapter?.title, `Capítulo ${n}`),
          content: ensureString(chapter?.text, ""),
          status: ensureString(chapter?.status, "PENDING") === "COMPLETED" ? "COMPLETED" : "PENDING",
        });
      }

      const repairedMaster = await buildMasterServer(projectId);
      await insertMasterSnapshot(projectId, legacyRepair.title, repairedMaster);
      (full as any).master_document = {
        title: legacyRepair.title,
        text: repairedMaster,
        chunks: repairedMaster ? [{ index: 1, total: 1, text: repairedMaster }] : [],
      };
      delete (full as any).__legacyRepair;
      // La primera carga de la demo reparada continúa automáticamente con la
      // propuesta, introducción y los 12 capítulos pendientes.
      fullBookAutostartRef.current = projectId;
      setAutostartSignal((value) => value + 1);
    }

    setProjects((prev) => {
      const has = prev.some((p) => p.id === projectId);
      const next = !has ? [full, ...prev] : prev.map((p) => (p.id === projectId ? full : p));
      projectsRef.current = next;
      return next;
    });
    return full;
  }, []);

  const refreshList = useCallback(async () => {
    const list = await listProjects();
    setProjects((prev) => {
      const prevById = new Map(prev.map((p) => [p.id, p]));
      const next: Project[] = [];
      for (const row of list) {
        const existing = prevById.get(row.id);
        if (existing) next.push(existing);
        else {
          next.push({
            id: row.id,
            title: row.title,
            state: normalizeProjectState({ project_id: row.id, book_title: row.title, book_topic: row.topic ?? "", outline_12: [] }),
            master_document: { title: row.title, text: "", chunks: [] } as any,
            dashboard: null,
            generation_progress: {} as any,
          } as any);
        }
      }
      projectsRef.current = next;
      return next;
    });
  }, []);

  const didLoadListRef = useRef(false);
  useEffect(() => {
    if (!profile?.has_access) return;
    if (didLoadListRef.current) return;
    didLoadListRef.current = true;
    refreshList().catch((e) => setError(normalizeError(e)));
  }, [profile?.has_access, refreshList]);

  const didAutoSelectRef = useRef(false);
  useEffect(() => {
    if (!profile?.has_access) return;
    if (didAutoSelectRef.current) return;
    if (activeProjectId) {
      didAutoSelectRef.current = true;
      return;
    }
    if (projects.length > 0) {
      didAutoSelectRef.current = true;
      setActiveProjectId(projects[0].id);
    }
  }, [activeProjectId, profile?.has_access, projects]);

  useEffect(() => {
    if (!profile?.has_access) return;
    if (!activeProjectId) return;

    const p = projects.find((x) => x.id === activeProjectId);
    const st: any = (p as any)?.state ?? {};
    const maybeEmpty = !p || (!ensureArray(st?.chapters, []).length && !ensureString((p as any)?.master_document?.text, "").trim());
    if (maybeEmpty) hydrateProject(activeProjectId).catch((e) => setError(normalizeError(e)));
  }, [activeProjectId, hydrateProject, profile?.has_access, projects]);

  /* -------------------------- persistence helpers -------------------------- */

  const persistProjectMeta = useCallback(async (proj: Project) => {
    const st: any = proj.state ?? {};
    await updateProject(proj.id, {
      title: proj.title,
      topic: st.book_topic ?? null,
      audience: st.audience ?? null,
      tone_style: st.tone_style ?? null,
      dossier: (proj as any).dashboard ?? (st.dossier ?? {}) ?? {},
      outline_12: st.outline_12 ?? [],
      continuity_pack: st.continuity_pack ?? {},
    });
  }, []);

  const upsertOneSectionFromState = useCallback(async (proj: Project, kind: "proposal" | "intro" | "chapter", chapterNum?: number) => {
    const st: any = proj.state ?? {};

    if (kind === "proposal") {
      const text = ensureString(st?.proposal?.text, "");
      const sid = await upsertSection({
        project_id: proj.id,
        type: "PROPOSAL",
        chapter_number: null,
        title: "Propuesta editorial",
        content: text,
        status: ensureString(st?.proposal?.status, "PENDING") === "COMPLETED" ? "COMPLETED" : "PENDING",
      });
      await insertSectionVersion(sid, text);
      return;
    }

    if (kind === "intro") {
      const text = ensureString(st?.introduction?.text, "");
      const sid = await upsertSection({
        project_id: proj.id,
        type: "INTRODUCTION",
        chapter_number: null,
        title: "Introducción",
        content: text,
        status: ensureString(st?.introduction?.status, "PENDING") === "COMPLETED" ? "COMPLETED" : "PENDING",
      });
      await insertSectionVersion(sid, text);
      return;
    }

    const n = Number(chapterNum ?? 0) || 0;
    if (!n) return;

    const ch = ensureArray<any>(st?.chapters, []).find((c: any) => Number(c?.chapter_number ?? 0) === n);
    const title = ensureString(ch?.title, `Capítulo ${n}`);
    const text = ensureString(ch?.text, "");

    const sid = await upsertSection({
      project_id: proj.id,
      type: "CHAPTER",
      chapter_number: n,
      title,
      content: text,
      status: ensureString(ch?.status, "PENDING") === "COMPLETED" ? "COMPLETED" : "PENDING",
    });
    await insertSectionVersion(sid, text);
  }, []);

  const rebuildAndSnapshotMaster = useCallback(async (proj: Project) => {
    const masterText = await buildMasterServer(proj.id);
    await insertMasterSnapshot(proj.id, proj.title, masterText);
    return masterText;
  }, []);

  /* -------------------------- auth actions -------------------------- */

  const handleSignIn = useCallback(async () => {
    setError(null);
    setAuthNotice(null);
    setAuthBusy(true);
    try {
      const e = email.trim();
      if (!e || !password) throw new Error("Escribe email y clave.");
      const { data, error: signErr } = await supabase.auth.signInWithPassword({ email: e, password });
      if (signErr) throw signErr;
      setSession(data.session);
      await refreshApprovalStatus();
    } catch (e) {
      setError(normalizeError(e));
    } finally {
      setAuthBusy(false);
    }
  }, [email, password, refreshApprovalStatus]);

  const handleSignUp = useCallback(async () => {
    setError(null);
    setAuthNotice(null);
    setAuthBusy(true);
    try {
      const e = email.trim();
      const name = fullName.trim();
      const ph = phone.trim();

      if (!e || !password) throw new Error("Escribe email y clave.");
      if (!name) throw new Error("Escribe tu nombre.");
      if (!ph) throw new Error("Escribe tu WhatsApp/teléfono.");

      const { data, error: upErr } = await supabase.auth.signUp({ email: e, password });
      if (upErr) throw upErr;

      if (!data.session) throw new Error('Tu Supabase tiene "Confirm email" activado. Desactívalo para flujo inmediato.');

      setSession(data.session);

      const uid = data.session.user.id;

      // IMPORTANTE:
      // Nunca hacemos upsert con has_access:false desde el cliente.
      // Si el usuario ya fue aprobado, un upsert así puede tumbar o bloquear el acceso.
      const { data: existingProfile, error: existingProfileErr } = await supabase
        .from("profiles")
        .select("user_id")
        .eq("user_id", uid)
        .maybeSingle();

      if (existingProfileErr) throw existingProfileErr;

      if (!existingProfile) {
        const { error: insertProfileErr } = await supabase.from("profiles").insert({
          user_id: uid,
          email: e,
          full_name: name,
          phone: ph,
        });

        if (insertProfileErr) throw insertProfileErr;
      } else {
        const { error: updateProfileErr } = await supabase
          .from("profiles")
          .update({
            email: e,
            full_name: name,
            phone: ph,
          })
          .eq("user_id", uid);

        if (updateProfileErr) throw updateProfileErr;
      }

      const { data: existingRequest, error: existingRequestErr } = await supabase
        .from("access_requests")
        .select("id")
        .eq("user_id", uid)
        .order("created_at", { ascending: false })
        .limit(1);

      if (existingRequestErr) throw existingRequestErr;

      if (!existingRequest?.[0]) {
        const { error: requestErr } = await supabase.from("access_requests").insert({
          user_id: uid,
          email: e,
          full_name: name,
          phone: ph,
          status: "PENDING",
        });

        if (requestErr) throw requestErr;
      }

      await refreshApprovalStatus();
    } catch (e) {
      setError(normalizeError(e));
    } finally {
      setAuthBusy(false);
    }
  }, [email, fullName, password, phone, refreshApprovalStatus]);

  const clearDeviceTimers = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }

    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    clearDeviceTimers();

    try {
      const currentDeviceId = deviceId || (typeof window !== "undefined" ? window.localStorage.getItem(DEVICE_STORAGE_KEY) || "" : "");
      if (currentDeviceId) {
        await supabase.rpc("revoke_my_device_session", {
          p_device_id: currentDeviceId,
        });
      }
    } catch {
      // Si la RPC no existe o falla, igual cerramos Auth.
    }

    deviceAutoClaimAttemptedRef.current = false;
    setDeviceAllowed(false);
    setDeviceBusy(false);
    setDeviceNotice(null);
    setDeviceError(null);
    setOtherDevice(null);
    await supabase.auth.signOut();
  }, [clearDeviceTimers, deviceId]);


  /* -------------------------- device/session gate -------------------------- */

  const claimDeviceSession = useCallback(makeClaimDeviceSession({ session, profile, deviceId, setDeviceId, setDeviceBusy, setDeviceError, setDeviceNotice, setOtherDevice, setDeviceAllowed }), [deviceId, profile?.has_access, session?.user?.id]);

  useEffect(() => {
    if (!session?.user?.id) return;
    if (!profile?.has_access) return;
    if (deviceAllowed) return;
    if (deviceBusy) return;
    if (deviceAutoClaimAttemptedRef.current) return;

    deviceAutoClaimAttemptedRef.current = true;
    claimDeviceSession().catch((e) => setDeviceError(`Device gate: ${normalizeError(e)}`));
  }, [claimDeviceSession, deviceAllowed, deviceBusy, profile?.has_access, session?.user?.id]);

  useEffect(() => {
    if (!session?.user?.id || !profile?.has_access || !deviceAllowed || !deviceId) return;

    const signOutForInactivity = async () => {
      clearDeviceTimers();

      try {
        await supabase.rpc("revoke_my_device_session", {
          p_device_id: deviceId,
        });
      } catch {
        // Igual cerramos sesión local.
      }

      setDeviceAllowed(false);
      setDeviceNotice(null);
      setOtherDevice(null);
      setDeviceError("Sesión cerrada por 30 minutos sin actividad.");
      await supabase.auth.signOut();
    };

    const resetIdleTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        signOutForInactivity().catch(() => {});
      }, IDLE_TIMEOUT_MS);
    };

    const events: Array<keyof WindowEventMap> = ["mousemove", "keydown", "click", "scroll", "touchstart"];

    resetIdleTimer();

    for (const eventName of events) {
      window.addEventListener(eventName, resetIdleTimer, { passive: true });
    }

    const onVisibilityChange = () => {
      if (!document.hidden) resetIdleTimer();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      for (const eventName of events) {
        window.removeEventListener(eventName, resetIdleTimer);
      }
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [clearDeviceTimers, deviceAllowed, deviceId, profile?.has_access, session?.user?.id]);

  useEffect(() => {
    if (!session?.user?.id || !profile?.has_access || !deviceAllowed || !deviceId) return;

    const heartbeat = async () => {
      try {
        const { data, error: touchErr } = await supabase.rpc("touch_device_session", {
          p_device_id: deviceId,
        });

        if (touchErr) throw touchErr;

        if (data !== true) {
          clearDeviceTimers();
          setDeviceAllowed(false);
          setDeviceError("Tu sesión venció o fue reemplazada por otro dispositivo.");
          await supabase.auth.signOut();
        }
      } catch (e) {
        setDeviceError(`Heartbeat: ${normalizeError(e)}`);
      }
    };

    heartbeatTimerRef.current = setInterval(() => {
      heartbeat().catch(() => {});
    }, HEARTBEAT_MS);

    heartbeat().catch(() => {});

    return () => {
      if (heartbeatTimerRef.current) {
        clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
    };
  }, [clearDeviceTimers, deviceAllowed, deviceId, profile?.has_access, session?.user?.id]);


  /* -------------------------- app UI actions -------------------------- */

  const handleSelectProject = useCallback(async (id: string) => {
    setActiveProjectId(id);
    setViewMode("plan");
    setError(null);
    try {
      await hydrateProject(id);
    } catch (e) {
      setError(normalizeError(e));
    }
  }, [hydrateProject]);

  const handleDeleteProject = useCallback(async (id: string) => {
    setError(null);
    try {
      await deleteProject(id);
      const nextProjects = projectsRef.current.filter((p) => p.id !== id);
      projectsRef.current = nextProjects;
      setProjects(nextProjects);
      if (activeProjectId === id) {
        setActiveProjectId(nextProjects[0]?.id ?? null);
      }
    } catch (e) {
      setError(normalizeError(e));
    }
  }, [activeProjectId]);

  const handleStartNewBook = useCallback(makeHandleStartNewBook({ setIsLoading, setError, defaultChapterWords, persistProjectMeta, upsertOneSectionFromState, rebuildAndSnapshotMaster, projectsRef, setProjects, setActiveProjectId, fullBookAutostartRef, setViewMode, setMessages }), [persistProjectMeta, rebuildAndSnapshotMaster, upsertOneSectionFromState]);

  const generateSectionCore = useCallback(makeGenerateSectionCore({ projectsRef, activeProjectId, setError, globalGenLockRef, anyGenerating, setSectionProgress, requestSeqRef, defaultChapterWords, persistProjectMeta, upsertOneSectionFromState, rebuildAndSnapshotMaster, updateProjectById }), [
    activeProjectId,
    anyGenerating,
    defaultChapterWords,
    persistProjectMeta,
    rebuildAndSnapshotMaster,
    setSectionProgress,
    updateProjectById,
    upsertOneSectionFromState,
  ]);

  const handleGenerateSection = useCallback((action: string, chapterNum?: number) => generateSectionCore(action, chapterNum), [generateSectionCore]);

  // GENELIBROS_10_10_SINGLE_ORCHESTRATOR
  // Único orquestador del libro completo: propuesta -> introducción -> capítulos.
  // Reintenta fallos transitorios y solo declara terminado cuando no queda nada pendiente.
  const handleGenerateRemaining = useCallback(makeHandleGenerateRemaining({ globalGenLockRef, anyGenerating, setIsLoading, setError, projectsRef, activeProjectId, generateSectionCore }), [activeProjectId, anyGenerating, generateSectionCore]);

  useEffect(() => {
    const pendingProjectId = fullBookAutostartRef.current;

    if (!pendingProjectId || pendingProjectId !== activeProjectId) return;

    // Consumir el marker antes de arrancar evita duplicados por rerender.
    fullBookAutostartRef.current = null;

    const timer = window.setTimeout(() => {
      void handleGenerateRemaining();
    }, 250);

    return () => window.clearTimeout(timer);
  }, [activeProjectId, autostartSignal, handleGenerateRemaining]);

  const handleEditSection = useCallback(async (payload: any) => {
    const proj = projectsRef.current.find((p) => p.id === activeProjectId);
    if (!proj) return;
    setError(null);

    try {
      const st: any = proj.state ?? {};
      const draft = JSON.parse(JSON.stringify(st));

      if (payload.kind === "proposal") {
        draft.proposal = { ...(draft.proposal ?? {}), text: payload.text, status: "COMPLETED" };
      } else if (payload.kind === "intro") {
        draft.introduction = { ...(draft.introduction ?? {}), text: payload.text, status: "COMPLETED" };
      } else if (payload.kind === "chapter") {
        const n = Number(payload.chapterNumber ?? 0) || 0;
        const chs = ensureArray<any>(draft.chapters, []);
        const idx = chs.findIndex((c: any) => Number(c?.chapter_number ?? 0) === n);
        const base = idx >= 0 ? chs[idx] : { chapter_number: n };
        const updated = {
          ...base,
          chapter_number: n,
          title: ensureString(payload.title, ensureString(base?.title, `Capítulo ${n}`)),
          text: payload.text,
          status: "COMPLETED",
        };
        if (idx >= 0) chs[idx] = updated;
        else chs.push(updated);
        draft.chapters = chs;
      }

      const merged = normalizeProjectState(draft);
      const masterLocal = buildMasterFromState(merged, proj.title);

      const next: Project = {
        ...proj,
        state: merged,
        master_document: { ...(proj as any).master_document, text: masterLocal, chunks: [{ index: 1, total: 1, text: masterLocal }] },
      } as any;

      (next as any).generation_progress = recomputeGenerationProgress(next);
      projectsRef.current = projectsRef.current.map((p) => (p.id === proj.id ? next : p));
      updateProjectById(proj.id, () => next);

      if (payload.kind === "proposal") await upsertOneSectionFromState(next, "proposal");
      if (payload.kind === "intro") await upsertOneSectionFromState(next, "intro");
      if (payload.kind === "chapter") await upsertOneSectionFromState(next, "chapter", payload.chapterNumber);

      const masterText = await rebuildAndSnapshotMaster(next);
      const nextWithMaster = {
        ...next,
        master_document: { ...(next as any).master_document, text: masterText, chunks: [{ index: 1, total: 1, text: masterText }] },
      } as Project;
      projectsRef.current = projectsRef.current.map((p) => (p.id === proj.id ? nextWithMaster : p));
      updateProjectById(proj.id, () => nextWithMaster);
    } catch (e) {
      setError(normalizeError(e));
    }
  }, [activeProjectId, rebuildAndSnapshotMaster, updateProjectById, upsertOneSectionFromState]);

  const handleSaveSnapshot = useCallback(async () => {
    const proj = projectsRef.current.find((p) => p.id === activeProjectId);
    if (!proj) return;
    setError(null);
    try {
      const masterText = await rebuildAndSnapshotMaster(proj);
      const nextWithMaster = {
        ...proj,
        master_document: { ...(proj as any).master_document, text: masterText, chunks: [{ index: 1, total: 1, text: masterText }] },
      } as Project;
      projectsRef.current = projectsRef.current.map((p) => (p.id === proj.id ? nextWithMaster : p));
      updateProjectById(proj.id, () => nextWithMaster);
    } catch (e) {
      setError(normalizeError(e));
    }
  }, [activeProjectId, rebuildAndSnapshotMaster, updateProjectById]);

  /* ------------------------------ render gates ------------------------------ */

  if (!session) {
    return (
      <AuthScreen
        buildTag={BUILD_TAG}
        mode={authMode}
        onMode={(m) => {
          setAuthMode(m);
          setAuthNotice(null);
          setError(null);
        }}
        email={email}
        setEmail={setEmail}
        password={password}
        setPassword={setPassword}
        fullName={fullName}
        setFullName={setFullName}
        phone={phone}
        setPhone={setPhone}
        busy={authBusy}
        onSubmit={authMode === "signin" ? handleSignIn : handleSignUp}
        error={error}
        notice={authNotice}
      />
    );
  }

  if (!profile || !profile.has_access) {
    const em = profile?.email || session?.user?.email || "";
    return (
      <AccessProcessingScreen
        email={em}
        busy={gateBusy}
        requestStatus={request?.status}
        error={error}
        onRefresh={() => refreshApprovalStatus().catch((e) => setError(normalizeError(e)))}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!deviceAllowed) {
    const em = profile?.email || session?.user?.email || "";
    return (
      <DeviceSessionScreen
        email={em}
        busy={deviceBusy}
        error={deviceError}
        notice={deviceNotice}
        otherDevice={otherDevice}
        onEnterHere={() => {
          deviceAutoClaimAttemptedRef.current = false;
          claimDeviceSession({ force: true }).catch((e) => setDeviceError(normalizeError(e)));
        }}
        onRefresh={() => {
          deviceAutoClaimAttemptedRef.current = false;
          claimDeviceSession().catch((e) => setDeviceError(normalizeError(e)));
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  /* ------------------------------ approved main UI ------------------------------ */

  return (
    <div className="h-screen w-full bg-slate-950 text-slate-100">
      <div className="flex h-full min-h-0 font-sans">
        <aside className="w-1/4 min-w-[280px] h-full bg-slate-900 border-r border-slate-800 flex flex-col">
          <div className="p-4 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <PenSquareIcon className="w-8 h-8 text-indigo-400" />
              <div className="min-w-0">
                <h1 className="text-xl font-bold tracking-tight text-white truncate">BestSeller</h1>
                <div className="text-[10px] text-slate-500 font-mono truncate">{BUILD_TAG}</div>
              </div>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
            <div className="bg-slate-950/40 border border-slate-800 rounded-xl p-3">
              <div className="text-[10px] font-black tracking-widest uppercase text-slate-400">
                Longitud por capítulo (global)
              </div>

              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setDefaultChapterWords(3000)}
                  className={`flex-1 py-2 rounded-lg text-xs font-black transition ${
                    defaultChapterWords === 3000 ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-200 hover:bg-slate-700"
                  }`}
                >
                  3000
                </button>
                <button
                  type="button"
                  onClick={() => setDefaultChapterWords(6000)}
                  className={`flex-1 py-2 rounded-lg text-xs font-black transition ${
                    defaultChapterWords === 6000 ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-200 hover:bg-slate-700"
                  }`}
                >
                  6000
                </button>
              </div>

              <div className="mt-2 flex gap-2">
                <input
                  type="number"
                  value={defaultChapterWords}
                  onChange={(e) => setDefaultChapterWords(Number(e.target.value || 3000))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs"
                  min={500}
                  max={20000}
                  step={100}
                />
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={async () => {
                    try {
                      setSavingSettings(true);
                      const v = await upsertUserSettings(defaultChapterWords);
                      setDefaultChapterWords(v);
                    } catch (e) {
                      setError(normalizeError(e));
                    } finally {
                      setSavingSettings(false);
                    }
                  }}
                  className="px-3 py-2 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50"
                >
                  Guardar
                </button>
              </div>
            </div>

            <TableOfContents
              projects={projects}
              activeProjectId={activeProjectId}
              onSelectProject={handleSelectProject}
              onSave={handleSaveSnapshot}
              onCreateNew={() => {
                didAutoSelectRef.current = true;
                setActiveProjectId(null);
                setMessages([initialWelcomeMessage]);
                setError(null);
              }}
              onDeleteProject={handleDeleteProject as any}
              isLoading={isLoading || anyGenerating}
            />

            <button
              type="button"
              onClick={handleSignOut}
              className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl font-black text-xs uppercase tracking-widest transition-colors"
            >
              Cerrar sesión
            </button>
          </div>
        </aside>

        <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-slate-950">
          {activeProject && (
            <div className="shrink-0 bg-slate-900 border-b border-slate-800 flex">
              <button
                onClick={() => setViewMode("plan")}
                className={`flex-1 py-3 text-sm font-bold border-b-2 transition-all ${
                  viewMode === "plan"
                    ? "border-indigo-500 text-indigo-300 bg-indigo-500/10"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <RocketIcon className="w-4 h-4 inline mr-2" /> Arquitectura Editorial
              </button>

              <button
                onClick={() => setViewMode("book")}
                className={`flex-1 py-3 text-sm font-bold border-b-2 transition-all ${
                  viewMode === "book"
                    ? "border-indigo-500 text-indigo-300 bg-indigo-500/10"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <BookOpenIcon className="w-4 h-4 inline mr-2" /> Documento Maestro
              </button>

              <button
                onClick={() => setViewMode("os4")}
                className={`flex-1 py-3 text-sm font-bold border-b-2 transition-all ${
                  viewMode === "os4"
                    ? "border-fuchsia-500 text-fuchsia-300 bg-fuchsia-500/10"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                SUPREME OS
              </button>
            </div>
          )}

          <div className="relative flex-1 min-h-0 overflow-y-auto">
            {activeProject ? (
              viewMode === "plan" ? (
                <div className="min-h-full bg-slate-950">
                  <GenerationDashboard
                    project={activeProject}
                    onGenerate={handleGenerateSection}
                    onGenerateRemaining={handleGenerateRemaining}
                    onOpenBookView={() => setViewMode("book")}
                    isGeneratingGlobal={isLoading || anyGenerating}
                  />
                </div>
              ) : viewMode === "os4" ? (
                <div className="min-h-full bg-slate-950">
                  <AutonomousPublishingOS
                    project={activeProject}
                    defaultChapterWords={defaultChapterWords}
                    onProjectUpdated={(nextProject) => {
                      projectsRef.current = projectsRef.current.map((p) =>
                        p.id === nextProject.id ? nextProject : p
                      );
                      updateProjectById(nextProject.id, () => nextProject);
                    }}
                  />
                </div>
              ) : (
                <div className="min-h-full bg-slate-950">
                  <BookViewer project={activeProject} onEditSection={handleEditSection as any} />
                </div>
              )
            ) : (
              <div className="min-h-full bg-slate-950">
                <ChatInterface messages={messages} isLoading={isLoading} onSendMessage={handleStartNewBook} error={error} />
              </div>
            )}

            {error && (
              <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 bg-red-500/15 border border-red-500/30 text-red-200 px-4 py-2 rounded text-sm">
                {error}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};

export default App;
