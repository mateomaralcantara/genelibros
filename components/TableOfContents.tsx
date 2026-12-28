import React, { useMemo } from 'react';
import type { Project } from '../types';
import { countWords } from '../utils/helpers';
import BookDesign from './BookDesign';
import SideMenu from './SideMenu';
import { bookSections } from '../src/lib/bookSections';
import type { DraftDesign } from '../src/lib/bookDesign';
import { FileTextIcon, PlusCircleIcon, SaveIcon, CheckCircleIcon, CircleIcon, RocketIcon } from './Icons';

interface SidebarProps {
  projects: Project[];
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  onSave: () => void;
  onCreateNew: () => void;
  onDeleteProject?: (id: string) => void;
  isLoading: boolean;
  draft: DraftDesign;
  onDraft: (patch: Partial<DraftDesign>) => void;
  onImagesSaved: () => void;
  /** Ajustes que se muestran dentro de «Libro nuevo». */
  newBookSettings?: React.ReactNode;
}

function getMasterTextForCount(p: Project): string {
  const md: Record<string, unknown> = (p as any)?.master_document ?? {};
  const direct = typeof md?.text === 'string' ? md.text.trim() : '';
  if (direct) return direct;

  const chunks = Array.isArray(md?.chunks) ? md.chunks : [];
  if (!chunks.length) return '';

  return chunks
    .slice()
    .sort((a: any, b: any) => (a?.index ?? 0) - (b?.index ?? 0))
    .map((c: Record<string, unknown>) => (typeof c?.text === 'string' ? c.text : ''))
    .join('')
    .trim();
}

function normalizeProgressKeyFromMenuItem(item: Record<string, unknown>): string {
  const rawId = String(item?.id ?? '').trim();
  const id = rawId.toLowerCase();
  const label = String(item?.label ?? '').toLowerCase();

  // proposal
  if (id.includes('proposal') || label.includes('propuesta')) return 'proposal';

  // intro
  if (id.includes('intro') || id.includes('introduction') || label.includes('introdu')) return 'intro';

  // chapter numbers: from id or label
  const numMatch = rawId.match(/(\d{1,2})/) || String(item?.label ?? '').match(/(\d{1,2})/);
  if (numMatch) {
    const n = Number.parseInt(numMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return `chap-${n}`;
  }

  // if already like chap-3
  if (id.startsWith('chap-')) return rawId;

  return rawId || '';
}

function buildFallbackMenuItemsFromState(project: Project): Array<{ id: string; label: string }> {
  const st: Record<string, unknown> = (project as any)?.state ?? {};
  const outline = Array.isArray(st?.outline_12) ? st.outline_12 : [];
  const chapters = Array.isArray(st?.chapters) ? st.chapters : [];

  const chaptersItems = (outline.length ? outline : chapters).map((o: Record<string, unknown>, idx: number) => {
    const n = Number(o?.chapter_number ?? (idx + 1)) || (idx + 1);
    const title = String(o?.chapter_title ?? o?.title ?? `Capítulo ${n}`).trim();
    const cleanTitle = /^(?:cap[ií]tulo|chapter|parte)\s*\d+\s*$/i.test(title) ? `Capítulo ${n}` : title;
    // Mantén label legible sin duplicar "Capítulo"
    const label = cleanTitle.toLowerCase().startsWith('capítulo') ? cleanTitle : `Capítulo ${n}: ${cleanTitle}`;
    return { id: `chap-${n}`, label };
  });

  return [
    { id: 'proposal', label: 'Propuesta editorial' },
    { id: 'intro', label: 'Introducción' },
    ...chaptersItems,
  ];
}

const TableOfContents: React.FC<SidebarProps> = ({
  projects,
  activeProjectId,
  onSelectProject,
  onSave,
  onCreateNew,
  onDeleteProject,
  isLoading,
  draft,
  onDraft,
  onImagesSaved,
  newBookSettings,
}) => {
  const safeProjects = Array.isArray(projects) ? projects : [];

  const activeProject = useMemo(
    () => safeProjects.find((p) => p.id === activeProjectId) ?? null,
    [safeProjects, activeProjectId]
  );

  // Optimización: calcula palabras una sola vez por render de lista
  const wordsByProjectId = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of safeProjects) {
      m.set(p.id, countWords(getMasterTextForCount(p)));
    }
    return m;
  }, [safeProjects]);

  const activeMenuItems = useMemo(() => {
    if (!activeProject) return [];

    const dash: Record<string, unknown> = (activeProject as any)?.dashboard ?? null;
    const dashItems = Array.isArray(dash?.menu_items) ? dash.menu_items : [];

    // Fix: si no hay menu_items, construimos el menú desde el state (outline_12)
    if (dashItems.length) return dashItems;

    return buildFallbackMenuItemsFromState(activeProject);
  }, [activeProject]);

  return (
    <div className="space-y-2">
      <SideMenu id="side:new" title="Libro nuevo" defaultOpen>
        <button
          onClick={onCreateNew}
          className="w-full flex items-center justify-center gap-2 py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl font-black text-xs uppercase tracking-widest transition-colors shadow-lg shadow-indigo-600/20"
        >
          <PlusCircleIcon className="w-4 h-4" /> Crear Nuevo Libro
        </button>
        {newBookSettings}
      </SideMenu>

      <SideMenu id="side:library" title="Mis libros" note={safeProjects.length ? String(safeProjects.length) : undefined} defaultOpen>
        {!safeProjects.length && <p className="text-xs text-slate-400">Aún no tienes libros.</p>}
          <div className="space-y-1">
            {safeProjects.map((p) => {
              const totalWords = wordsByProjectId.get(p.id) ?? 0;

              return (
                <div
                  key={p.id}
                  className={`w-full flex items-stretch gap-2 p-3 rounded-xl transition-all ${
                    p.id === activeProjectId
                      ? 'bg-indigo-500/10 text-indigo-400 ring-1 ring-indigo-500/30'
                      : 'hover:bg-slate-700/50 text-slate-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectProject(p.id)}
                    className="flex-1 min-w-0 flex flex-col items-start gap-1 text-left"
                  >
                    <div className="flex items-center gap-3 w-full">
                      <FileTextIcon className="w-4 h-4 shrink-0" />
                      <span className="truncate flex-1 text-left font-bold text-sm">{p.title}</span>
                    </div>

                    <div className="flex items-center gap-2 ml-7">
                      <span className="text-[10px] font-mono text-slate-400">{totalWords.toLocaleString()} palabras</span>
                    </div>
                  </button>

                  {onDeleteProject && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`¿Borrar «${p.title}» con todos sus capítulos? No se puede deshacer.`)) onDeleteProject(p.id);
                      }}
                      className="shrink-0 px-2 rounded-lg text-[10px] font-black uppercase tracking-widest bg-red-500/10 border border-red-500/20 text-red-200 hover:bg-red-500/15"
                      title="Borrar este libro"
                      aria-label={`Borrar ${p.title}`}
                    >
                      Borrar
                    </button>
                  )}
                </div>
              );
            })}
          </div>
      </SideMenu>

      <BookDesign
        menuId="side"
        projectId={activeProjectId}
        title={activeProject?.title ?? ''}
        sections={bookSections(activeProject)}
        draft={draft}
        onDraft={onDraft}
        onImagesSaved={onImagesSaved}
      />

      {activeProject && (
        <SideMenu id="side:structure" title="Estructura del libro">
            <div className="space-y-0.5">
              {activeMenuItems.map((item: Record<string, unknown>, idx: number) => {
                const key = normalizeProgressKeyFromMenuItem(item) || `item-${idx}`;
                const status = (((activeProject as { generation_progress?: unknown }).generation_progress?.[key] ?? 'pending') as
                  | 'pending'
                  | 'generating'
                  | 'completed'
                  | 'error');

                const safeKey = String(item?.id ?? key ?? idx);
                const label = String(item?.label ?? item?.title ?? key).trim();

                return (
                  <div
                    key={safeKey}
                    className="flex items-center gap-3 p-2 rounded-lg text-[11px] text-slate-300 hover:bg-slate-700/30 transition-colors"
                  >
                    <div className="shrink-0">
                      {status === 'completed' ? (
                        <CheckCircleIcon className="w-3.5 h-3.5 text-green-500" />
                      ) : status === 'generating' ? (
                        <RocketIcon className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
                      ) : status === 'error' ? (
                        <CircleIcon className="w-3.5 h-3.5 text-red-400" />
                      ) : (
                        <CircleIcon className="w-3.5 h-3.5 text-slate-600" />
                      )}
                    </div>

                    <span
                      className={`truncate ${
                        status === 'generating'
                          ? 'text-slate-400'
                          : status === 'error'
                            ? 'text-red-300'
                            : status === 'completed'
                              ? 'text-slate-100 font-medium'
                              : 'text-slate-200'
                      }`}
                    >
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
        <button
          onClick={onSave}
          className="w-full flex items-center justify-center gap-2 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl font-bold text-xs transition-colors"
        >
          <SaveIcon className="w-4 h-4" /> Guardar Estado
        </button>
        </SideMenu>
      )}

      {isLoading && <p role="status" className="px-2 text-xs text-indigo-300">Generando…</p>}
    </div>
  );
};

export default TableOfContents;
