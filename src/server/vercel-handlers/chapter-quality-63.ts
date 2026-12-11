import type { ErrorLike } from "../../lib/error-like.js";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

export const maxDuration = 60;

type AnyRow =
  Record<string, any>;

const QUALITY_TARGET = 9.5;

function clean(value: unknown) {
  return String(
    value ?? ""
  ).trim();
}

function adminClient() {
  const url =
    clean(
      process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL
    );

  const key =
    clean(
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
    );

  if (!url || !key) {
    throw new Error(
      "Supabase server-side no configurado."
    );
  }

  return createClient(
    url,
    key,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );
}

async function authenticate(req: any) {

  const authorization =
    clean(
      req.headers?.authorization
    );

  const token =
    authorization
      .toLowerCase()
      .startsWith("bearer ")
      ? authorization.slice(7).trim()
      : "";

  if (!token) {
    throw Object.assign(
      new Error("UNAUTHORIZED"),
      {
        statusCode: 401,
      }
    );
  }

  const url =
    clean(
      process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL
    );

  const anon =
    clean(
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY
    );

  const auth =
    createClient(
      url,
      anon,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );

  const {
    data,
    error,
  } =
    await auth.auth
      .getUser(token);

  if (
    error ||
    !data?.user?.id
  ) {
    throw Object.assign(
      new Error("UNAUTHORIZED"),
      {
        statusCode: 401,
      }
    );
  }

  return data.user;
}

function hash(value: unknown) {
  return crypto
    .createHash("sha256")
    .update(
      String(value || ""),
      "utf8"
    )
    .digest("hex");
}

function quality(job: AnyRow) {
  return (
    job?.result?.quality &&
    typeof job.result.quality ===
      "object"
      ? job.result.quality
      : null
  );
}

function score(job: AnyRow) {
  const n =
    Number(
      quality(job)?.overallScore
    );

  return Number.isFinite(n)
    ? Number(n.toFixed(2))
    : null;
}

function matchesCurrent(
  job: AnyRow,
  currentHash: string
) {

  const result =
    job?.result &&
    typeof job.result ===
      "object"
      ? job.result
      : {};

  const hashes = [
    result.manualAppliedHash,
    result.appliedHash,
    result.contentHash,
    result.candidateHash,
    result.finalCandidateHash,
  ]
    .map(clean)
    .filter(Boolean);

  if (
    hashes.includes(currentHash)
  ) {
    return true;
  }

  const contents = [
    result?.finalCandidate?.content,

    typeof result?.finalCandidate ===
      "string"
      ? result.finalCandidate
      : null,

    result?.manualFinal?.content,

    typeof result?.manualFinal ===
      "string"
      ? result.manualFinal
      : null,

    result?.finalContent,
    result?.final_content,
  ]
    .filter(
      x =>
        typeof x === "string" &&
        x.trim()
    );

  return contents.some(
    content =>
      hash(content) ===
      currentHash
  );
}

function timeOf(row: AnyRow) {
  const value =
    Date.parse(
      row?.completed_at ||
      row?.updated_at ||
      row?.created_at ||
      ""
    );

  return Number.isFinite(value)
    ? value
    : 0;
}

export default async function handler(
  req: any,
  res: any
) {
  try {

    if (req.method !== "GET") {
      return res
        .status(405)
        .json({
          ok: false,
          error:
            "METHOD_NOT_ALLOWED",
        });
    }

    const user =
      await authenticate(req);

    const projectId =
      clean(
        req.query?.project_id
      );

    if (!projectId) {
      return res
        .status(400)
        .json({
          ok: false,
          error:
            "project_id requerido",
        });
    }

    const admin =
      adminClient();

    const {
      data: project,
      error: projectError,
    } =
      await admin
        .from("projects")
        .select("id,user_id")
        .eq("id", projectId)
        .eq("user_id", user.id)
        .maybeSingle();

    if (projectError) {
      throw projectError;
    }

    if (!project) {
      return res
        .status(404)
        .json({
          ok: false,
          error:
            "PROJECT_NOT_FOUND",
        });
    }

    const {
      data: sections,
      error: sectionsError,
    } =
      await admin
        .from("sections")
        .select(
          "id,chapter_number,title,content"
        )
        .eq(
          "project_id",
          projectId
        )
        .eq(
          "type",
          "CHAPTER"
        )
        .order(
          "chapter_number",
          {
            ascending: true,
          }
        );

    if (sectionsError) {
      throw sectionsError;
    }

    // ======================================================
    // GENELIBROS_V13_2_LIGHTWEIGHT_JOBS
    // ======================================================

    const JOB_METADATA_LIMIT =
      250;

    const JOB_RESULT_SAMPLE_PER_CHAPTER =
      4;

    // ------------------------------------------------------
    // FASE 1:
    // metadata solamente.
    // ------------------------------------------------------

    const {
      data: jobMeta,
      error: jobMetaError,
    } =
      await admin
        .from("deep_work_jobs")
        .select(
          [
            "id",
            "chapter_number",
            "status",
            "progress",
            "created_at",
            "updated_at",
            "completed_at",
          ].join(",")
        )
        .eq(
          "project_id",
          projectId
        )
        .eq(
          "user_id",
          user.id
        )
        .order(
          "created_at",
          {
            ascending: false,
          }
        )
        .limit(
          JOB_METADATA_LIMIT
        );

    if (jobMetaError) {
      throw jobMetaError;
    }

    const metaRows =
      (jobMeta || []) as AnyRow[];

    // ------------------------------------------------------
    // Seleccionar hasta 4 COMPLETED por capítulo.
    // ------------------------------------------------------

    const completedIdsByChapter =
      new Map<
        number,
        string[]
      >();

    for (const job of metaRows) {

      if (
        clean(
          job.status
        ).toUpperCase() !==
        "COMPLETED"
      ) {
        continue;
      }

      const chapterNumber =
        Number(
          job.chapter_number ||
          0
        );

      const jobId =
        clean(
          job.id
        );

      if (
        !chapterNumber ||
        !jobId
      ) {
        continue;
      }

      const ids =
        completedIdsByChapter.get(
          chapterNumber
        ) || [];

      if (
        ids.length >=
        JOB_RESULT_SAMPLE_PER_CHAPTER
      ) {
        continue;
      }

      ids.push(jobId);

      completedIdsByChapter.set(
        chapterNumber,
        ids
      );
    }

    const resultIds =
      Array.from(
        completedIdsByChapter.values()
      ).flat();

    // ------------------------------------------------------
    // FASE 2:
    // traer result solamente para esos IDs.
    // ------------------------------------------------------

    let resultRows: AnyRow[] =
      [];

    if (resultIds.length) {

      const {
        data,
        error,
      } =
        await admin
          .from("deep_work_jobs")
          .select(
            "id,result"
          )
          .eq(
            "project_id",
            projectId
          )
          .eq(
            "user_id",
            user.id
          )
          .in(
            "id",
            resultIds
          );

      if (error) {
        throw error;
      }

      resultRows =
        (data || []) as AnyRow[];
    }

    const resultById =
      new Map<
        string,
        any
      >();

    for (const row of resultRows) {

      const id =
        clean(
          row.id
        );

      if (!id) {
        continue;
      }

      resultById.set(
        id,
        row.result ??
        null
      );
    }

    // ------------------------------------------------------
    // Rehidratar metadata + result selectivo.
    // ------------------------------------------------------

    const jobs: AnyRow[] =
      metaRows.map(
        (job: AnyRow) => ({
          ...job,

          result:
            resultById.get(
              clean(
                job.id
              )
            ) ??
            null,
        })
      );

    const chapters =
      (sections || [])
        .map((section: AnyRow) => {

          const chapterNumber =
            Number(
              section.chapter_number ||
              0
            );

          const currentHash =
            hash(
              section.content ||
              ""
            );

          const chapterJobs =
            (jobs || [])
              .filter(
                (job: AnyRow) =>
                  Number(
                    job.chapter_number ||
                    0
                  ) === chapterNumber
              )
              .sort(
                (
                  a: AnyRow,
                  b: AnyRow
                ) =>
                  timeOf(b) -
                  timeOf(a)
              );

          const active =
            chapterJobs.find(
              (job: AnyRow) =>
                [
                  "QUEUED",
                  "RUNNING",
                  "RETRYING",
                ].includes(
                  clean(
                    job.status
                  ).toUpperCase()
                )
            ) || null;

          const verified =
            chapterJobs.find(
              (job: AnyRow) =>
                clean(
                  job.status
                ).toUpperCase() ===
                  "COMPLETED" &&
                score(job) !== null &&
                matchesCurrent(
                  job,
                  currentHash
                )
            ) || null;

          const currentScore =
            verified
              ? score(verified)
              : null;

          const candidate =
            chapterJobs.find(
              (job: AnyRow) =>
                clean(
                  job.status
                ).toUpperCase() ===
                  "COMPLETED" &&
                score(job) !== null &&
                !matchesCurrent(
                  job,
                  currentHash
                )
            ) || null;

          return {
            section_id:
              section.id,

            chapter_number:
              chapterNumber,

            score:
              currentScore,

            verdict:
              verified
                ? clean(
                    quality(
                      verified
                    )?.verdict
                  ) || null
                : null,

            verified_current:
              currentScore !== null,

            can_improve:
              currentScore === null ||
              currentScore <
                QUALITY_TARGET,

            active:
              Boolean(active),

            active_progress:
              Number(
                active?.progress ||
                0
              ),

            candidate_job_id:
              candidate?.id ||
              null,

            candidate_score:
              candidate
                ? score(candidate)
                : null,

            candidate_verdict:
              candidate
                ? clean(
                    quality(
                      candidate
                    )?.verdict
                  ) || null
                : null,
          };
        });

    return res
      .status(200)
      .json({
        ok: true,
        version: "6.3.0",
        quality_target:
          QUALITY_TARGET,
        chapters,
      });

  } catch (error_: unknown) {
    const error = error_ as ErrorLike;

    const status =
      Number(
        error?.statusCode
      ) || 500;

    return res
      .status(status)
      .json({
        ok: false,
        error:
          status === 401
            ? "UNAUTHORIZED"
            : "QUALITY_STATUS_FAILED",
        message:
          status === 401
            ? undefined
            : clean(
                error?.message ||
                error
              ),
      });
  }
}
