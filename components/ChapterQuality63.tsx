import type { ErrorLike } from "../src/lib/error-like.js";
import React, {
  useCallback,
  useEffect,
  useState,
} from "react";
import { supabase } from "../src/lib/supabase";

import {
  GENELIBROS_MIN_ACCEPTABLE_SCORE,
  GENELIBROS_APPROVED_SCORE,
} from "../src/lib/chapter-quality-policy";

const QUALITY_TARGET = 9.5;

type QualityRow = {
  chapter_number: number;
  score: number | null;
  verdict?: string | null;
  verified_current?: boolean;
  can_improve: boolean;
  active?: boolean;
  active_progress?: number;
  candidate_score?: number | null;
  candidate_verdict?: string | null;
  candidate_job_id?: string | null;
};

type QualityResponse = {
  ok?: boolean;
  chapters?: QualityRow[];
  error?: string;
  message?: string;
};

const cache = new Map<
  string,
  {
    time: number;
    data: QualityResponse;
  }
>();

const requests =
  new Map<
    string,
    Promise<QualityResponse>
  >();

// GENELIBROS_63_CANONICAL_AUTH
async function authHeaders() {
  const {
    data,
    error,
  } = await supabase.auth.getSession();

  if (error) {
    throw new Error(
      "No se pudo leer la sesión Supabase: " +
      error.message
    );
  }

  const token =
    data.session?.access_token;

  if (!token) {
    throw new Error(
      "No hay sesión Supabase activa."
    );
  }

  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

const GENELIBROS_QUALITY_HTTP_TIMEOUT_MS = 18000;
const GENELIBROS_ACTIVE_STALL_MS = 120000;

async function qualityFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs =
    GENELIBROS_QUALITY_HTTP_TIMEOUT_MS
): Promise<Response> {

  const controller =
    new AbortController();

  const timer =
    globalThis.setTimeout(
      () => controller.abort(),
      timeoutMs
    );

  try {

    return await fetch(
      input,
      {
        ...init,
        signal: controller.signal,
      }
    );

  } catch (err_: unknown) {
    const err = err_ as ErrorLike;

    if (
      err?.name === "AbortError"
    ) {
      throw new Error(
        "Quality no respondió dentro de 18 segundos."
      );
    }

    throw err;

  } finally {

    globalThis.clearTimeout(timer);
  }
}

async function fetchQuality(
  projectId: string,
  force = false
): Promise<QualityResponse> {

  const cached =
    cache.get(projectId);

  if (
    !force &&
    cached &&
    Date.now() - cached.time < 4000
  ) {
    return cached.data;
  }

  if (!force) {
    const current =
      requests.get(projectId);

    if (current) return current;
  }

  const request =
    qualityFetch(
      `/api/chapter-quality-63?project_id=${encodeURIComponent(
        projectId
      )}`,
      {
        method: "GET",
        headers: await authHeaders(),
        credentials: "include",
        cache: "no-store",
      }
    )
      .then(async response => {
        const data =
          await response.json();

        if (!response.ok) {
          throw new Error(
            data?.message ||
            data?.error ||
            `HTTP ${response.status}`
          );
        }

        cache.set(
          projectId,
          {
            time: Date.now(),
            data,
          }
        );

        return data;
      })
      .finally(() => {
        requests.delete(projectId);
      });

  requests.set(
    projectId,
    request
  );

  return request;
}

export default function ChapterQuality63(
  props: {
    projectId?: string | null;
    chapterNumber?: number | null;
  }
) {

  const projectId =
    String(
      props.projectId || ""
    ).trim();

  const chapterNumber =
    Number(
      props.chapterNumber || 0
    );

  const [row, setRow] =
    useState<QualityRow | null>(null);

  const [loaded, setLoaded] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState("");

  const [
    activeObservedAt,
    setActiveObservedAt,
  ] =
    useState<number | null>(null);

  const load =
    useCallback(
      async (force = false) => {

        if (
          !projectId ||
          !chapterNumber
        ) {
          return;
        }

        try {
          const result =
            await fetchQuality(
              projectId,
              force
            );

          const current =
            (result.chapters || [])
              .find(
                item =>
                  Number(
                    item.chapter_number
                  ) === chapterNumber
              ) || null;

          setRow(current);
          setError("");

        } catch (err_: unknown) {
          const err = err_ as ErrorLike;
          setError(
            String(
              err?.message ||
              "No se pudo cargar Quality."
            )
          );

        } finally {
          setLoaded(true);
        }
      },
      [
        projectId,
        chapterNumber,
      ]
    );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    // GENELIBROS_V13_3_FAIL_OPEN
    //
    // Si Quality falla, abrimos el circuito.
    // No repetimos requests automáticamente.
    //
    // El resto de GeneLibros continúa funcionando.
    if (!projectId || error) return;

    const timer =
      window.setInterval(
        () => {
          void load(false);
        },
        row?.active && !error
          ? 5000
          : 15000
      );

    return () =>
      window.clearInterval(timer);

  }, [
    projectId,
    row?.active,
    error,
    load,
  ]);

  // GENELIBROS_ACTIVE_WATCHDOG
  useEffect(() => {

    if (!row?.active) {

      setActiveObservedAt(null);

      return;
    }

    setActiveObservedAt(
      Date.now()
    );

  }, [
    row?.active,
    row?.active_progress,
  ]);

  async function improve() {
    if (
      busy ||
      row?.active ||
      !projectId ||
      !chapterNumber
    ) {
      return;
    }

    try {
      setBusy(true);
      setError("");

      const response =
        await qualityFetch(
          "/api/deep-work-jobs",
          {
            method: "POST",
            headers: await authHeaders(),
            credentials: "include",

            body: JSON.stringify({
              action: "enqueue",

              project_id:
                projectId,

              chapter_number:
                chapterNumber,

              operation:
                "IMPROVE",

              depth:
                "SUPREME",

              objective:
                "Mejorar profundamente este capítulo preservando hechos, continuidad, voz, estructura y propósito editorial. Elevar la calidad hacia 9.5/10 sin inventar información, sin relleno y sin degradar las partes que ya funcionan.",
            }),
          }
        );

      const data =
        await response.json();

      if (!response.ok) {
        throw new Error(
          data?.message ||
          data?.error ||
          `HTTP ${response.status}`
        );
      }

      cache.delete(projectId);

      await load(true);

    } catch (err_: unknown) {
      const err = err_ as ErrorLike;
      setError(
        String(
          err?.message ||
          "No se pudo iniciar la mejora."
        )
      );

    } finally {
      setBusy(false);
    }
  }

  if (
    !projectId ||
    !chapterNumber
  ) {
    return null;
  }

  // ========================================================
  // GENELIBROS_V13_3_1_HIDE_OFFLINE
  //
  // Quality sigue siendo fail-open.
  // Si el servicio no está disponible:
  // no bloquea nada y tampoco ensucia la interfaz.
  // ========================================================

  if (error) {
    return null;
  }

  const score =
    row?.score ?? null;

  const targetReached =
    score !== null &&
    score >=
      GENELIBROS_APPROVED_SCORE;

  const serverActive =
    Boolean(row?.active);

  const activeStalled =
    serverActive &&
    activeObservedAt !== null &&
    Date.now() - activeObservedAt >=
      GENELIBROS_ACTIVE_STALL_MS;

  const active =
    serverActive &&
    !activeStalled &&
    !error;

  const candidateReady =
    !active &&
    row?.candidate_score != null &&
    Number(
      row.candidate_score
    ) >= GENELIBROS_APPROVED_SCORE &&
    String(
      row?.candidate_verdict || ""
    ).toUpperCase() ===
      "APPROVED";

  const showImprove =
    loaded &&
    !serverActive &&
    !error &&
    !busy &&
    score !== null &&
    score >=
      GENELIBROS_MIN_ACCEPTABLE_SCORE &&
    score <
      GENELIBROS_APPROVED_SCORE &&
    !candidateReady &&
    Boolean(row?.can_improve);

  let label = "…";

  if (loaded) {

    if (score === null) {

      label =
        "Sin puntuación";

    } else if (
      score >=
      GENELIBROS_APPROVED_SCORE
    ) {

      label =
        `${score.toFixed(1)}/10 ✓`;

    } else if (
      score >=
      GENELIBROS_MIN_ACCEPTABLE_SCORE
    ) {

      label =
        `${score.toFixed(1)}/10 · Opcional`;

    } else {

      label =
        `${score.toFixed(1)}/10 · Requiere mejora`;
    }
  }


  return (
    <span
      data-genelibros-quality-63="true"
      data-quality-error={error || undefined}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        marginLeft: 8,
        flexWrap: "wrap",
        verticalAlign: "middle",
      }}
    >
      <span
        title={
          targetReached
            ? "Objetivo Genelibros 6.3 alcanzado."
            : score === null
              ? "La versión actual todavía no tiene Quality verificado."
              : `Objetivo: ${GENELIBROS_APPROVED_SCORE.toFixed(1)}/10`
        }
        style={{
          display: "inline-flex",
          alignItems: "center",
          minHeight: 26,
          padding: "4px 9px",
          borderRadius: 999,
          whiteSpace: "nowrap",
          fontSize: 12,
          fontWeight: 800,

          border:
            targetReached
              ? "1px solid #86efac"
              : score === null
                ? "1px solid #d1d5db"
                : score >= GENELIBROS_MIN_ACCEPTABLE_SCORE
                  ? "1px solid #fde68a"
                  : "1px solid #fecaca",

          background:
            targetReached
              ? "#f0fdf4"
              : score === null
                ? "#f9fafb"
                : score >= GENELIBROS_MIN_ACCEPTABLE_SCORE
                  ? "#fffbeb"
                  : "#fef2f2",

          color:
            targetReached
              ? "#166534"
              : score === null
                ? "#4b5563"
                : score >= GENELIBROS_MIN_ACCEPTABLE_SCORE
                  ? "#92400e"
                  : "#991b1b",
        }}
      >
        {label}
      </span>

      {active && (
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            color: "#4338ca",
          }}
        >
          Mejorando
          {Number(
            row?.active_progress || 0
          ) > 0
            ? ` ${Math.round(
                Number(
                  row?.active_progress
                )
              )}%`
            : "…"}
        </span>
      )}

      {error && (
        <span
          title={error}
          style={{
            fontSize: 11,
            fontWeight: 800,
            color: "#b45309",
          }}
        >
          ⚠ Error temporal
        </span>
      )}

      {serverActive &&
        activeStalled &&
        !error && (
          <span
            title="El trabajo sigue marcado como activo, pero no reporta progreso nuevo."
            style={{
              fontSize: 11,
              fontWeight: 800,
              color: "#b45309",
            }}
          >
            ⚠ Proceso sin progreso
          </span>
        )}

      {candidateReady && (
        <span
          style={{
            fontSize: 11,
            fontWeight: 800,
            color: "#0369a1",
          }}
        >
          Nueva{" "}
          {Number(
            row?.candidate_score
          ).toFixed(1)}
          /10 lista
        </span>
      )}

      {showImprove && (
        <button
          type="button"
          onClick={improve}
          disabled={busy}
          style={{
            border:
              "1px solid #c7d2fe",
            background:
              busy
                ? "#e5e7eb"
                : "#eef2ff",
            color: "#3730a3",
            borderRadius: 8,
            padding: "4px 10px",
            minHeight: 28,
            fontSize: 12,
            fontWeight: 800,
            cursor:
              busy
                ? "wait"
                : "pointer",
          }}
        >
          {busy
            ? "Iniciando…"
            : "Mejorar"}
        </button>
      )}

      {error && (
        <span
          title={error}
          style={{
            color: "#b91c1c",
            fontSize: 11,
            cursor: "help",
          }}
        >
          ⚠
        </span>
      )}
    </span>
  );
}
