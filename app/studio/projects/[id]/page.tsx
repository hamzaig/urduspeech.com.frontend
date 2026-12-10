"use client";
import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Captions,
  Clock,
  Ellipsis,
  Film,
  Music2,
  Palette,
  Maximize2,
  Minimize2,
  PanelTopClose,
  PanelTopOpen,
  X,
  ChevronDown,
  Play,
  Save,
  Download,
  RefreshCw,
} from "lucide-react";
import {
  api,
  mutation,
  explain,
  ApiError,
  recentSignInMessage,
} from "@/lib/api";
import {
  firstDraftProblem,
  captionReviewHint,
  captionSavePayload,
  editCaptionField,
  hasCaptionEdits,
  joinCaption,
  replaceCaptions,
  splitCaption,
  MAX_CAPTION_PATCH_BYTES,
  type CaptionEditResult,
  type LiteralReplacement,
  type DraftCue as Cue,
} from "@/lib/caption-edits";
import { startDownload } from "@/lib/download";
import { sameRenderAppearance } from "@/lib/render-appearance";
import {
  applyLook,
  cleanLook,
  sameLook,
  type CaptionLook,
} from "@/lib/caption-look";
import {
  latestAvailableRender,
  loadAvailableRender,
} from "@/lib/project-render-history";
import type {
  Defaults,
  Project,
  Track,
  TrackList,
  Transcript,
  TranscriptList,
  JobStatusV1,
  Render,
  ExportFile,
  ProjectActivity,
  AudioTrackStatus,
  Usage,
} from "@/lib/contracts";
import { PageTitle, ErrorNotice, Saved } from "@/components/common";
import { outputLabel, type Preset } from "@/components/output-options";
import {
  TemplateLine,
  templateLabel,
  templateFrame,
} from "@/components/caption-template";
import {
  ProjectCaptionLines,
  ProjectCaptionTools,
} from "@/components/project-caption-lines";
import { ProjectExports } from "@/components/project-exports";
import { Mp4Preflight } from "@/components/mp4-preflight";
import { FinalVideoReview } from "@/components/final-video-review";
import { CaptionQualityPrompt } from "@/components/caption-quality";
import { openFeedback } from "@/lib/feedback";
import { ProjectStyle } from "@/components/project-style";
import "./workspace.css";
import {
  MediaReadiness,
  type MediaCheckPhase,
} from "@/components/media-readiness";
import { jobFailure, recoveryLinks } from "@/lib/processing-failure";
import {
  CaptionStage,
  StageTransport,
  type CaptionPlacement,
} from "@/components/caption-stage";
import { GenerationPanel } from "@/components/generation-panel";
import { WizardSteps } from "@/components/wizard-steps";
import type { CaptionFontChoice } from "@/lib/caption-fonts";
import { ResumeUpload } from "@/components/resume-upload";
const terminal = ["completed", "failed", "cancelled"];
const settledJobs = [
  ...terminal,
  "ready_for_review",
  "partial_ready",
  "validation_failed",
  "deleting",
  "deleted",
];
const trackExpected = (job: JobStatusV1) =>
  job.capabilities.timedCaptionsReady ||
  ["ready_for_review", "render_pending", "rendering"].includes(job.state);
export default function ProjectEditor({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return <CaptionProject key={id} id={id} />;
}

function CaptionProject({ id }: { id: string }) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null),
    [tracks, setTracks] = useState<TrackList["tracks"]>([]),
    [track, setTrack] = useState<Track | null>(null),
    [cues, setCues] = useState<Cue[]>([]),
    [transcript, setTranscript] = useState<Transcript | null>(null),
    [job, setJob] = useState<JobStatusV1 | null>(null),
    [render, setRender] = useState<Render | null>(null),
    [renderExpired, setRenderExpired] = useState(false),
    [presets, setPresets] = useState<Preset[]>([]),
    [preset, setPreset] = useState(""),
    [files, setFiles] = useState<ExportFile[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [editFeedback, setEditFeedback] = useState(""),
    [saved, setSaved] = useState(""),
    [remoteMedia, setRemoteMedia] = useState<{
      url: string;
      audio: boolean;
    } | null>(null),
    [previewState, setPreviewState] = useState<
      "loading" | "ready" | "pending" | "expired" | "error"
    >("loading"),
    [time, setTime] = useState(0),
    [remove, setRemove] = useState(false),
    [placement, setPlacement] = useState<CaptionPlacement | null>(null),
    [look, setLook] = useState<CaptionLook | null>(null),
    [fonts, setFonts] = useState<CaptionFontChoice | null>(null),
    [appearanceStatus, setAppearanceStatus] = useState<
      "saved" | "saving" | "error"
    >("saved"),
    [appearanceError, setAppearanceError] = useState(""),
    [appearanceRevision, setAppearanceRevision] = useState(0),
    [portrait, setPortrait] = useState(false);
  // Serialize appearance writes so a slower earlier PATCH cannot replace a later choice.
  const appearanceEdit = useRef(0);
  const appearanceQueue = useRef(Promise.resolve());
  const [priorPlacementRender, setPriorPlacementRender] = useState<
    string | undefined
  >();
  const [mediaPhase, setMediaPhase] = useState<MediaCheckPhase>("verifying");
  const mediaReady = mediaPhase === "ready";
  const [renderPlan, setRenderPlan] = useState<Usage["plan"] | null>(null);
  const [renderPreflight, setRenderPreflight] =
    useState<AudioTrackStatus["renderPreflight"]>();
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [tool, setTool] = useState<"captions" | "style">("captions");
  const [previewEnlarged, setPreviewEnlarged] = useState(false);
  const [previewCollapsed, setPreviewCollapsed] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [watching, setWatching] = useState<{
    id: string;
    style: string;
  } | null>(null);
  const watchButton = useRef<HTMLButtonElement>(null);
  const exportDialog = useRef<HTMLDialogElement>(null);
  const detailDialog = useRef<HTMLDialogElement>(null);
  const [mediaDimensions, setMediaDimensions] = useState<{
    width: number;
    height: number;
    durationMs: number;
  } | null>(null);
  const [previewPosition, setPreviewPosition] = useState<number | null>(null);
  const player = useRef<HTMLMediaElement>(null);
  // Resume point and retry budget when a signed storage URL lapses mid-session.
  const resumeAt = useRef(0);
  const previewRetries = useRef(0);
  const replacements = useRef<LiteralReplacement[]>([]);
  const dirty = useMemo(
    () => !!track && hasCaptionEdits(track.content.cues, cues),
    [track, cues],
  );
  const pendingCaptionSave = useRef<{
    trackId: string;
    etag: string;
    body: string;
    key: string;
  } | null>(null);
  const alive = useRef(true);
  async function load(selectLatestTrack = false) {
    const [p, t, v, styles, activity] = await Promise.all([
      api<Project>("/v1/projects/" + id),
      api<TrackList>(`/v1/projects/${id}/caption-tracks`),
      api<TranscriptList>(`/v1/projects/${id}/transcripts`),
      api<{ presets: Preset[] }>("/v1/caption-presets"),
      api<ProjectActivity>(`/v1/projects/${id}/activity`),
    ]);
    if (!alive.current) return;
    // Before generation starts, the project is set up in the caption wizard
    // (it restores the customer's step and choices), not on this page.
    const uploaded = activity.uploads.length > 0,
      uploading = activity.uploads.some((upload) =>
        ["uploading", "completing"].includes(upload.state),
      );
    if (
      uploaded &&
      !uploading &&
      !activity.jobs.length &&
      !t.tracks.length &&
      !v.versions.length
    ) {
      router.replace(`/studio/new?project=${id}`);
      return;
    }
    if (!appearanceEdit.current) {
      const saved = p.settings.captionPlacement as
        CaptionPlacement | null | undefined;
      setPlacement(saved ?? null);
      setLook(cleanLook(p.settings.captionLook as CaptionLook | null));
      setFonts((p.settings.captionFonts as CaptionFontChoice | null) ?? null);
    }
    setTracks(t.tracks);
    setPresets(styles.presets);
    setUploadId(
      activity.uploads.find((upload) =>
        ["uploading", "completing"].includes(upload.state),
      )?.id ?? null,
    );
    const preferred =
      t.tracks.find(
        (entry) => entry.variant === (p.settings.outputVariant ?? "urdu"),
      ) ?? t.tracks[0];
    const latest = v.versions.at(-1);
    const [
      recoveredJob,
      recoveredRender,
      recoveredFiles,
      recoveredTranscript,
      initialTrack,
    ] = await Promise.all([
      activity.jobs[0]
        ? api<JobStatusV1>("/v1/jobs/" + activity.jobs[0].id)
        : Promise.resolve(null),
      latestAvailableRender(activity.renders),
      Promise.all(
        activity.exports.map((file) =>
          api<ExportFile>("/v1/exports/" + file.id),
        ),
      ),
      latest ? api<Transcript>("/v1/transcripts/" + latest.id) : null,
      preferred && (!track || (selectLatestTrack && track.id !== preferred.id))
        ? api<Track>("/v1/caption-tracks/" + preferred.id)
        : null,
    ]);
    if (!alive.current) return;
    setTranscript(recoveredTranscript);
    if (initialTrack) {
      replacements.current = [];
      setEditFeedback("");
      setTrack(initialTrack);
      setCues(initialTrack.content.cues);
    }
    setProject(p);
    setJob(recoveredJob);
    setRender(recoveredRender.render);
    setRenderExpired(recoveredRender.expired);
    setFiles(recoveredFiles);
    setPreset(
      (old) =>
        old ||
        (typeof p.settings.captionPresetVersionId === "string"
          ? p.settings.captionPresetVersionId
          : (styles.presets[0]?.id ?? "")),
    );
  }
  useEffect(() => {
    alive.current = true;
    try {
      setPriorPlacementRender(
        sessionStorage.getItem("urduspeech:placement-render:" + id) ??
          undefined,
      );
    } catch {}
    load().catch((e) => {
      if (alive.current) setError(explain(e));
    });
    return () => {
      alive.current = false;
    };
  }, [id]);
  useEffect(() => {
    if (
      !job ||
      (settledJobs.includes(job.state) && (track || !trackExpected(job)))
    )
      return;
    const timer = setTimeout(
      () => {
        api<JobStatusV1>("/v1/jobs/" + job.id)
          .then(async (j) => {
            if (!alive.current) return;
            if (
              (!track && trackExpected(j)) ||
              (!settledJobs.includes(job.state) &&
                settledJobs.includes(j.state))
            ) {
              await load(
                !settledJobs.includes(job.state) && !trackExpected(job),
              );
            } else {
              setJob(j);
            }
          })
          .catch((e) => {
            if (alive.current) {
              setError(explain(e));
              setJob((old) => (old ? { ...old } : old));
            }
          });
      },
      Math.max(2000, Math.min(job.retryAfterSeconds * 1000, 30000)),
    );
    return () => clearTimeout(timer);
  }, [job, track?.id]);
  useEffect(() => {
    if (!files.some((f) => f.state === "pending")) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      Promise.all(
        files.map((f) =>
          f.state === "pending"
            ? api<ExportFile>("/v1/exports/" + f.id)
            : Promise.resolve(f),
        ),
      )
        .then((f) => {
          if (alive.current && !cancelled) setFiles(f);
        })
        .catch((e) => {
          if (alive.current && !cancelled) {
            setError(explain(e));
            setFiles((old) => [...old]);
          }
        });
    }, 2500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [files]);
  useEffect(() => {
    if (!render || terminal.includes(render.state)) return;
    const timer = setTimeout(() => {
      loadAvailableRender(render.id)
        .then((r) => {
          if (alive.current) {
            setRender((current) => (current?.id === render.id ? r : current));
            if (!r) setRenderExpired(true);
          }
        })
        .catch((e) => {
          if (alive.current) {
            setError(explain(e));
            setRender((old) => (old ? { ...old } : old));
          }
        });
    }, 3000);
    return () => clearTimeout(timer);
  }, [render]);
  // Automatic embedding is enqueued after alignment. A ready caption track can
  // therefore arrive a few polls before the render exists.
  const expectAutoRender =
    project?.settings.autoEmbed === true &&
    !!track?.content.timingReady &&
    !track.parentTrackId &&
    track.content.variant === (project.settings.outputVariant ?? "urdu") &&
    renderPreflight !== null &&
    previewState !== "expired" &&
    !remoteMedia?.audio &&
    (render?.trackId !== track.id || render.presetVersionId !== preset);
  useEffect(() => {
    if (!expectAutoRender || !track) return;
    const trackId = track.id;
    const controller = new AbortController();
    const seen = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 2500;
    let polling = false;
    function schedule() {
      timer = setTimeout(discover, delay);
      delay = Math.min(delay * 2, 60000);
    }
    async function discover() {
      if (document.hidden || polling || controller.signal.aborted) return;
      clearTimeout(timer);
      polling = true;
      const options = { signal: controller.signal };
      try {
        const activity = await api<ProjectActivity>(
          `/v1/projects/${id}/activity`,
          options,
        );
        for (const item of activity.renders) {
          if (seen.has(item.id)) continue;
          const found = await loadAvailableRender(item.id, options);
          seen.add(item.id);
          if (!found) continue;
          if (found.trackId === trackId && found.presetVersionId === preset) {
            if (!controller.signal.aborted)
              setRender((old) => (old?.id === render?.id ? found : old));
            return;
          }
        }
      } catch {
        // A transient lookup failure leaves the editable track available.
      } finally {
        polling = false;
      }
      if (controller.signal.aborted) return;
      schedule();
    }
    if (exportOpen) void discover();
    else schedule();
    document.addEventListener("visibilitychange", discover);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", discover);
    };
  }, [id, expectAutoRender, track?.id, preset, render?.id, exportOpen]);

  useEffect(() => {
    function showLinkedPanel() {
      const hash = location.hash;
      if (hash === "#media-preview") setPreviewCollapsed(false);
      setExportOpen(hash === "#editor-exports");
      if (hash !== "#editor-exports")
        setTool(hash === "#caption-style" ? "style" : "captions");
    }
    showLinkedPanel();
    window.addEventListener("hashchange", showLinkedPanel);
    window.addEventListener("popstate", showLinkedPanel);
    return () => {
      window.removeEventListener("hashchange", showLinkedPanel);
      window.removeEventListener("popstate", showLinkedPanel);
    };
  }, [id]);

  function openTool(next: typeof tool) {
    setPreviewEnlarged(false);
    setTool(next);
    const fragment = { captions: "caption-editor", style: "caption-style" }[
      next
    ];
    if (location.hash !== "#" + fragment)
      window.history.replaceState(window.history.state, "", "#" + fragment);
  }

  // The editor always plays the uploaded source from storage (S3) through a
  // short-lived signed URL; no local copy of the recording is needed.
  async function loadPreview() {
    try {
      const preview = await api<{
        url: string;
        expiresIn: number;
        kind: "video" | "audio";
      }>(`/v1/projects/${id}/preview`);
      if (!alive.current) return;
      setRemoteMedia({ url: preview.url, audio: preview.kind === "audio" });
      setPreviewState("ready");
    } catch (e) {
      if (!alive.current) return;
      setRemoteMedia(null);
      setPreviewState(
        e instanceof ApiError && e.status === 410
          ? "expired"
          : e instanceof ApiError && e.status === 409
            ? "pending"
            : "error",
      );
    }
  }
  useEffect(() => {
    if (remoteMedia) return;
    void loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, mediaReady]);
  useEffect(() => {
    if (!appearanceRevision) return;
    const revision = appearanceRevision;
    const timer = setTimeout(() => {
      appearanceQueue.current = appearanceQueue.current.then(async () => {
        if (!alive.current || appearanceEdit.current !== revision) return;
        try {
          const p = await api<Project>(
            "/v1/projects/" + id,
            mutation("PATCH", {
              settings: {
                captionPlacement: placement,
                captionPresetVersionId: preset,
                captionLook: look,
                captionFonts: fonts,
              },
            }),
          );
          if (!alive.current || appearanceEdit.current !== revision) return;
          setProject(p);
          setAppearanceStatus("saved");
        } catch (e) {
          if (!alive.current || appearanceEdit.current !== revision) return;
          setAppearanceError(explain(e));
          setAppearanceStatus("error");
        }
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [id, appearanceRevision, preset, placement, look, fonts]);

  function queueAppearanceSave() {
    setAppearanceStatus("saving");
    setAppearanceError("");
    setAppearanceRevision(++appearanceEdit.current);
  }
  function chooseStyle(next: string) {
    if (next === preset) return;
    setPreset(next);
    queueAppearanceSave();
  }
  function changeLook(next: CaptionLook | null) {
    if (sameLook(next, look)) return;
    setLook(next);
    queueAppearanceSave();
  }
  function changeFonts(next: CaptionFontChoice) {
    if (next.urdu === fonts?.urdu && next.latin === fonts?.latin) return;
    setFonts(next);
    queueAppearanceSave();
  }
  function changePlacement(next: CaptionPlacement | null) {
    if (next?.y === placement?.y && next?.scale === placement?.scale) return;
    if (render && !render.appearance && render.id !== priorPlacementRender) {
      setPriorPlacementRender(render.id);
      try {
        sessionStorage.setItem("urduspeech:placement-render:" + id, render.id);
      } catch {}
    }
    setPlacement(next);
    queueAppearanceSave();
  }
  useEffect(() => {
    if (!dirty && appearanceStatus === "saved") return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, appearanceStatus]);
  async function action(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    setSaved("");
    try {
      await task();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }
  const updateCue = useCallback(
    (
      index: number,
      key: "text" | "startMs" | "endMs",
      value: string | number,
    ) => {
      setCues((old) =>
        old.map((c, i) =>
          i === index
            ? editCaptionField(c, key, value, track?.content.variant ?? "")
            : c,
        ),
      );
      setEditFeedback("");
      setError("");
      setSaved("");
    },
    [track?.content.variant],
  );
  const applyEdit = useCallback((result: CaptionEditResult) => {
    setError("");
    if ("error" in result) {
      setEditFeedback(result.error);
      return;
    }
    player.current?.pause();
    setCues(result.cues);
    setSaved("");
    setEditFeedback(result.message);
    if (result.focus !== undefined) {
      const position = result.focus;
      setPreviewPosition(position);
      requestAnimationFrame(() =>
        document
          .getElementById("caption-line-" + position)
          ?.querySelector("button")
          ?.focus(),
      );
    }
  }, []);
  const join = useCallback(
    async (index: number) => {
      if (!track) return;
      const applyJoin = (source?: string) =>
        applyEdit(
          joinCaption(
            cues,
            index,
            track.content.variant,
            track.content.mediaDurationMs,
            source,
          ),
        );
      const a = cues[index],
        b = cues[index + 1];
      const hasGap =
        a &&
        b &&
        Math.min(a.sourceEnd, b.sourceEnd) <
          Math.max(a.sourceStart, b.sourceStart);
      if (!hasGap) return applyJoin();
      if (transcript?.id === track.sourceVersionId)
        return applyJoin(transcript.text);
      if (track.content.variant === "urdu" && !track.parentTrackId)
        return applyJoin(track.content.plainText);
      await action(async () => {
        const source = await api<Transcript>(
          "/v1/transcripts/" + track.sourceVersionId,
        ).catch(() => null);
        if (!source || source.id !== track.sourceVersionId) {
          setEditFeedback(
            "The source transcript could not be loaded. Try joining again or keep these captions separate.",
          );
          return;
        }
        applyJoin(source.text);
      });
    },
    [track, transcript, cues, applyEdit],
  );
  function splitAtPlayhead() {
    if (!track) return;
    const media = player.current;
    const at = media && media.readyState > 0 ? media.currentTime * 1000 : time;
    applyEdit(
      splitCaption(
        cues,
        at,
        track.content.variant,
        track.content.mediaDurationMs,
      ),
    );
  }
  function replaceAll(find: string, replacement: string) {
    if (!track) return;
    if (!dirty) replacements.current = [];
    const result = replaceCaptions(
      cues,
      find,
      replacement,
      track.content.variant,
      track.content.mediaDurationMs,
      replacements.current.length,
    );
    if ("cues" in result)
      replacements.current = hasCaptionEdits(track.content.cues, result.cues)
        ? [...replacements.current, { find, replace: replacement }]
        : [];
    applyEdit(result);
  }
  async function switchTrack(next: string) {
    if (dirty && !window.confirm("Discard unsaved caption changes?")) return;
    await action(async () => {
      const t = await api<Track>("/v1/caption-tracks/" + next);
      setTrack(t);
      setCues(t.content.cues);
      replacements.current = [];
      setPreviewPosition(null);
      setEditFeedback("");
    });
  }
  async function save() {
    if (!track) return;
    await action(async () => {
      setEditFeedback("");
      const payload = captionSavePayload(
        track.content.cues,
        cues,
        replacements.current,
      );
      if (!payload) return;
      const problem = firstDraftProblem(track.content, cues);
      if (problem) {
        const c = cues[problem.index];
        setEditFeedback(`Caption ${problem.index + 1}: ${problem.message}`);
        const row = document.getElementById("caption-line-" + c.position);
        if (problem.field === "timing")
          row?.querySelector("details")?.setAttribute("open", "");
        requestAnimationFrame(() =>
          row
            ?.querySelector<HTMLElement>(
              problem.field === "timing" ? "input" : "textarea",
            )
            ?.focus(),
        );
        return;
      }
      const body = JSON.stringify(payload);
      const oversized =
        "These changes are too large for one save. Save fewer edits per version.";
      if (new Blob([body]).size > MAX_CAPTION_PATCH_BYTES) {
        setEditFeedback(oversized);
        return;
      }
      const pending = pendingCaptionSave.current;
      const key =
        pending?.trackId === track.id &&
        pending.etag === track.etag &&
        pending.body === body
          ? pending.key
          : crypto.randomUUID();
      pendingCaptionSave.current = {
        trackId: track.id,
        etag: track.etag,
        body,
        key,
      };
      let t: Track;
      try {
        t = await api<Track>("/v1/caption-tracks/" + track.id, {
          method: "PATCH",
          body,
          headers: { "If-Match": track.etag, "Idempotency-Key": key },
        });
      } catch (e) {
        if (
          e instanceof ApiError &&
          ["CAPTION_VERSION_CONFLICT", "CAPTION_SOURCE_CHANGED"].includes(
            e.code,
          )
        ) {
          setEditFeedback(
            "A newer version is available. Your draft is still here. Select the latest caption track to edit and save it.",
          );
          const list = await api<TrackList>(
            `/v1/projects/${id}/caption-tracks`,
          ).catch(() => null);
          if (list) setTracks(list.tracks);
          return;
        }
        if (e instanceof ApiError && e.code === "CAPTION_SOURCE_GAP") {
          setEditFeedback(
            "Transcript text between these captions has no timing. Keep them separate and use Export to download the full TXT.",
          );
          return;
        }
        if (e instanceof ApiError && e.status === 413) {
          setEditFeedback(oversized);
          return;
        }
        throw e;
      }
      pendingCaptionSave.current = null;
      setTrack(t);
      setCues(t.content.cues);
      setTracks((old) => [
        {
          id: t.id,
          sourceVersionId: t.sourceVersionId,
          version: t.version,
          parentTrackId: t.parentTrackId,
          variant: t.content.variant,
          timingReady: t.content.timingReady,
        },
        ...old.filter((entry) => entry.id !== t.id),
      ]);
      replacements.current = [];
      setSaved("Caption changes saved.");
    });
  }
  async function startProcessing() {
    await action(async () => {
      const j = await api<JobStatusV1>(
        `/v1/projects/${id}/process`,
        mutation("POST", {}, crypto.randomUUID()),
      );
      setJob(j);
    });
  }
  const transcriptVariant =
    transcript?.variants.find(
      (variant) => variant.kind === project?.settings.outputVariant,
    ) ??
    transcript?.variants.find((variant) => variant.kind === "urdu") ??
    transcript?.variants[0];
  async function exports() {
    const sourceVersionId = track?.sourceVersionId ?? transcript?.id;
    const variant = track?.content.variant ?? transcriptVariant?.kind;
    if (!sourceVersionId || !variant) return;
    await action(async () => {
      const result = await api<{ exports: ExportFile[] }>(
        `/v1/projects/${id}/exports`,
        mutation(
          "POST",
          {
            sourceVersionId,
            variant,
            trackId: track?.id,
            formats: track?.content.timingReady
              ? ["txt", "srt", "vtt"]
              : ["txt"],
          },
          crypto.randomUUID(),
        ),
      );
      setFiles((old) => [
        ...old.filter(
          (f) =>
            !result.exports.some(
              (next) =>
                next.id === f.id ||
                (next.trackId === f.trackId &&
                  next.sourceVersionId === f.sourceVersionId &&
                  next.variant === f.variant &&
                  next.format === f.format),
            ),
        ),
        ...result.exports,
      ]);
    });
  }
  async function renderVideo() {
    if (!track || !preset) return;
    await action(async () => {
      setRender(
        await api<Render>(
          `/v1/projects/${id}/renders`,
          mutation(
            "POST",
            {
              sourceVersionId: track.sourceVersionId,
              trackId: track.id,
              presetVersionId: preset,
            },
            crypto.randomUUID(),
          ),
        ),
      );
    });
  }
  async function decision(
    correctionId: string,
    decision: "accepted" | "rejected",
  ) {
    if (!transcript) return;
    await action(async () => {
      const t = await api<Transcript>(
        `/v1/transcripts/${transcript.id}/corrections/${correctionId}/decisions`,
        {
          ...mutation("POST", { decision }),
          headers: {
            "If-Match": transcript.etag,
            "Idempotency-Key": crypto.randomUUID(),
          },
        },
      );
      setTranscript(t);
      setTrack(null);
      setCues([]);
      replacements.current = [];
      setEditFeedback("");
      setSaved(
        "Correction decision saved. Reload captions when derivation finishes.",
      );
    });
  }
  const selectCue = useCallback((cue: Cue, play: boolean) => {
    setPreviewPosition(cue.position);
    const el = player.current;
    if (!el || el.readyState === 0) {
      setTime((at) =>
        !play && at >= cue.startMs && at < cue.endMs ? at : cue.startMs,
      );
      return;
    }
    if (!play) {
      el.pause();
      const at = Math.round(el.currentTime * 1000);
      if (at >= cue.startMs && at < cue.endMs) {
        setTime(at);
        return;
      }
    }
    const at = Math.max(
      0,
      Math.min(
        cue.startMs / 1000,
        Number.isFinite(el.duration) ? el.duration : Infinity,
      ),
    );
    el.currentTime = at;
    setTime(at * 1000);
    if (play) void el.play().catch(() => {});
  }, []);
  const englishFirst = useMemo(() => {
    if (track?.content.variant !== "bilingual") return false;
    const order =
      transcript?.id === track.sourceVersionId
        ? transcript.variants.find((v) => v.kind === "bilingual")?.content
            .bilingualOrder
        : null;
    if (order) return order === "english-first";
    // An older version can predate the current project settings. The saved lines retain their order.
    for (const cue of track.content.cues) {
      const lines = cue.text.split("\n");
      if (lines.length !== 2) continue;
      const [first, second] = lines.map((line) =>
        /\p{Script=Arabic}/u.test(line),
      );
      if (first !== second) return second;
    }
    return project?.settings.bilingualOrder === "english-first";
  }, [track, transcript, project?.settings.bilingualOrder]);
  const activeCue = cues.find((c) => time >= c.startMs && time < c.endMs);
  const playableMedia = previewState === "ready" ? remoteMedia : null;
  const activeTool = playableMedia?.audio ? "captions" : tool;
  const previewCue =
    cues.find(({ position }) => position === previewPosition) ?? cues[0];
  // The stage shows the cue under the playhead, or the selected/first cue
  // while paused at the start so its position can be adjusted.
  const stageCue =
    activeCue ?? (!playableMedia || time === 0 ? previewCue : undefined);
  const generating =
    !!job && !settledJobs.includes(job.state) && !trackExpected(job);
  const focusGeneration = generating || (!!job && trackExpected(job) && !track);
  const reviewing = !!(track || transcript) && !focusGeneration;
  useEffect(() => {
    if (!reviewing) return;
    const controller = new AbortController();
    api<Usage>("/v1/usage", { signal: controller.signal })
      .then(({ plan }) => {
        if (!controller.signal.aborted) setRenderPlan(plan);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [reviewing]);
  useEffect(() => {
    const dialog = exportDialog.current;
    if (!reviewing || !dialog) return;
    if (exportOpen && !dialog.open) dialog.showModal();
    else if (!exportOpen && dialog.open) dialog.close();
  }, [reviewing, exportOpen]);
  const hasCurrentRender =
    !!track &&
    render?.trackId === track.id &&
    render.presetVersionId === preset &&
    (render.appearance
      ? sameRenderAppearance(
          render.appearance.captionPlacement,
          render.appearance.captionFonts,
          placement,
          fonts,
          render.appearance.captionLook,
          look,
        )
      : render.id !== priorPlacementRender);
  const currentRender =
    hasCurrentRender && appearanceStatus === "saved" ? render : null;
  const visibleFiles = files.filter((file) =>
    track
      ? file.trackId === track.id
      : !file.trackId &&
        file.sourceVersionId === transcript?.id &&
        (!transcriptVariant || file.variant === transcriptVariant.kind),
  );
  const selectedPreset = presets.find(({ id }) => id === preset);
  // The template as the MP4 will draw it: the customer's look applied on top.
  const previewPreset = useMemo(
    () => selectedPreset && applyLook(selectedPreset, look),
    [selectedPreset, look],
  );
  const renderedPreset = presets.find((p) => p.id === render?.presetVersionId);
  const renderedStyle = renderedPreset
    ? templateLabel(renderedPreset)
    : (render?.presetVersionId.split(":")[0].replaceAll("-", " ") ??
      "Saved style");
  const reviewHint = track
    ? captionReviewHint(track.content.timingReady, track.content.qa.defects)
    : null;
  const videoBlock =
    appearanceStatus === "saving"
      ? "Saving your style and placement…"
      : appearanceStatus === "error"
        ? "Close Export and retry saving your style before creating the video."
        : previewState === "expired"
          ? "The source recording has expired. Available subtitle files are listed below."
          : renderPreflight === null || playableMedia?.audio
            ? "This project contains audio only. You can download the subtitle files below."
            : previewState === "pending"
              ? "Your upload is still being checked."
              : previewState === "loading"
                ? "Loading the source recording…"
                : !track?.content.timingReady
                  ? "The video needs timed captions before it can be exported."
                  : !previewPreset
                    ? "Choose a caption template in Style before exporting."
                    : "";
  const download = (path: string) => action(() => startDownload(path));
  const preflight = {
    details: renderPreflight,
    plan: renderPlan,
    sourceFrame: mediaDimensions,
    durationMs: track?.content.mediaDurationMs ?? mediaDimensions?.durationMs,
    audioOnly: remoteMedia?.audio,
  };
  const automaticMp4 = project?.settings.autoEmbed === true &&
    previewState !== "expired" && <Mp4Preflight {...preflight} automatic />;
  const cancelAction = generating && job.capabilities.canCancel && (
    <button
      className="secondary"
      disabled={busy}
      onClick={() =>
        (![
          "created",
          "upload_pending",
          "uploaded",
          "validating",
          "quota_reserved",
        ].includes(job.state) &&
          !window.confirm(
            "Cancelling now uses the reserved minutes. If your transcript has not been delivered yet, you can retry this upload in this project without using minutes again. Cancel processing?",
          )) ||
        action(async () =>
          setJob(
            await api<JobStatusV1>(
              "/v1/jobs/" + job.id + "/cancel",
              mutation("POST", {}, crypto.randomUUID()),
            ),
          ),
        )
      }
    >
      Cancel processing
    </button>
  );
  const hasDraft = !!(track || transcript);
  const failure = jobFailure(job);
  const recoveryLink =
    failure && failure.recovery !== "retry"
      ? recoveryLinks[failure.recovery]
      : null;
  const canRegenerate =
    !!track &&
    !job?.capabilities.canonicalText &&
    !recoveryLink &&
    !generating &&
    mediaReady &&
    !uploadId &&
    (!job || settledJobs.includes(job.state));
  const processingStatus =
    failure?.title ??
    job?.state.replaceAll("_", " ") ??
    (track
      ? "Captions ready"
      : transcript
        ? "Transcript ready"
        : mediaReady
          ? "Ready to transcribe"
          : "Media check");
  const projectDetails = (
    <div className="project-status-bar">
      <details className="processing-panel" open={!job && !hasDraft}>
        <summary>
          <strong>Project status</strong>
          <span className="status-label" role="status">
            {processingStatus}
          </span>
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <div className="processing-grid">
          <MediaReadiness
            projectId={id}
            onPhaseChange={setMediaPhase}
            onRenderPreflightChange={setRenderPreflight}
          />
          <section className="job-status" aria-label="Transcription">
            <p>
              {job
                ? `Completed stages: ${job.completedStages.join(", ") || "Waiting to start"}`
                : "Media is checked before processing. Start transcription once your upload has finished validation."}
            </p>
            {job && failure && reviewing && (
              <>
                <p>{failure.detail}</p>
                <p>Support reference: {job.supportId}</p>
                {recoveryLink && (
                  <Link href={recoveryLink.href}>{recoveryLink.label}</Link>
                )}
              </>
            )}
            {canRegenerate && automaticMp4}
            <div className="actions">
              {canRegenerate && (
                <button onClick={startProcessing} disabled={busy || dirty}>
                  <Play size={16} />
                  Generate again
                </button>
              )}
              {hasDraft && (
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    action(async () => {
                      await api(
                        `/v1/projects/${id}/make-default`,
                        mutation("POST", {}),
                      );
                      setSaved("These project choices are now your defaults.");
                    })
                  }
                >
                  Save as defaults
                </button>
              )}
            </div>
          </section>
        </div>
      </details>
      <button
        className="secondary refresh-project"
        aria-label="Refresh project"
        disabled={busy || dirty}
        onClick={() => action(load)}
      >
        <RefreshCw size={16} aria-hidden="true" />
        <span>Refresh</span>
      </button>
    </div>
  );

  const deleteProject = (
    <details className="danger-zone">
      <summary>Delete this project</summary>
      <p>Starts permanent deletion of this project and its media.</p>
      <label className="check-row">
        <input
          type="checkbox"
          checked={remove}
          onChange={(e) => setRemove(e.target.checked)}
        />
        I want to permanently delete this project.
      </label>
      <button
        className="danger"
        disabled={!remove || busy}
        onClick={() =>
          action(async () => {
            await api("/v1/projects/" + id, {
              method: "DELETE",
              headers: { "Idempotency-Key": crypto.randomUUID() },
            });
            router.push("/studio");
          })
        }
      >
        Delete project
      </button>
      {error === recentSignInMessage && (
        <p>
          <Link
            href={`/auth/sign-in?next=${encodeURIComponent("/studio/projects/" + id)}`}
          >
            Sign in again
          </Link>
        </p>
      )}
    </details>
  );
  const notices = (
    <>
      {error && (
        <ErrorNotice
          message={error}
          retry={project ? undefined : () => action(load)}
        />
      )}
      {saved && saved !== "Caption changes saved." && <Saved>{saved}</Saved>}
    </>
  );
  const back = (
    <Link
      className="desk-back"
      href="/studio"
      onNavigate={(event) => {
        if (
          (dirty || appearanceStatus !== "saved") &&
          !window.confirm("Leave with unsaved changes?")
        )
          event.preventDefault();
      }}
    >
      <ArrowLeft size={15} aria-hidden="true" />
      My projects
    </Link>
  );

  if (!project || !reviewing)
    return (
      <div className="page editor-page project-processing">
        {back}
        <PageTitle
          title={project ? <bdi>{project.title}</bdi> : "Your project"}
        />
        {notices}
        {!project && !error && <p role="status">Loading your project…</p>}
        {project && (
          <>
            {uploadId && (
              <ResumeUpload
                key={uploadId}
                uploadId={uploadId}
                onComplete={load}
              />
            )}
            {!uploadId && !job && !hasDraft && <WizardSteps current={5} />}
            {!uploadId && (focusGeneration || job || mediaReady) && (
              <GenerationPanel
                mp4Preflight={automaticMp4}
                job={job}
                cancelAction={cancelAction}
                mediaReady={mediaReady}
                busy={busy}
                onStart={startProcessing}
              />
            )}
            {!focusGeneration && (
              <>
                {!uploadId && projectDetails}
                {deleteProject}
              </>
            )}
          </>
        )}
      </div>
    );

  const tabs = [
    {
      id: "captions",
      label: "Captions",
      Icon: Captions,
      panel: "caption-editor",
    },
    { id: "style", label: "Style", Icon: Palette, panel: "caption-style" },
  ] as const;
  const fileReady = currentRender?.state === "completed";
  const filePending =
    currentRender?.state === "pending" || currentRender?.state === "rendering";
  const openExports = () => {
    setExportOpen(true);
    window.history.replaceState(window.history.state, "", "#editor-exports");
  };
  function watchFinal() {
    if (!currentRender || currentRender.state !== "completed" || dirty) return;
    player.current?.pause();
    exportDialog.current?.close();
    setExportOpen(false);
    setWatching({ id: currentRender.id, style: renderedStyle });
  }

  return (
    <div
      className="project-workspace"
      data-preview-collapsed={previewCollapsed || undefined}
    >
      <p className="sr-only" role="status">
        {track ? "Captions ready to edit." : "Transcript available."}
      </p>
      <header className="desk-header">
        <div className="desk-project">
          <div className="desk-breadcrumb">
            {back}
            <span aria-hidden="true">/</span>
            <span>Caption editor</span>
          </div>
          <div className="desk-project-title">
            <h1>
              <bdi>{project.title}</bdi>
            </h1>
          </div>
        </div>
        <div className="desk-header-actions">
          {filePending && (
            <span className="desk-save-state" role="status">
              <Clock size={14} />
              Preparing MP4
            </span>
          )}
          {fileReady && !dirty && (
            <button
              type="button"
              className="secondary watch-final"
              ref={watchButton}
              onClick={watchFinal}
              aria-haspopup="dialog"
              aria-label="Watch final video"
              title="Watch final video"
            >
              <Play size={16} aria-hidden="true" />
              <span>Watch final video</span>
            </button>
          )}
          <button
            className="desk-primary"
            type="button"
            onClick={openExports}
            aria-haspopup="dialog"
          >
            <Download size={17} aria-hidden="true" />
            Export
          </button>
          <button
            className="desk-menu"
            type="button"
            aria-label="Project details"
            title="Project details"
            onClick={() => detailDialog.current?.showModal()}
          >
            <Ellipsis size={21} />
          </button>
        </div>
      </header>
      {notices}
      {failure && job && (
        <aside className="desk-prompt" role="status">
          <strong>Latest caption attempt: {failure.title}.</strong>{" "}
          {failure.detail} {!recoveryLink && automaticMp4}
          {recoveryLink ? (
            <Link href={recoveryLink.href}>{recoveryLink.label}</Link>
          ) : (
            <button
              type="button"
              className="text-button"
              disabled={busy || dirty || !mediaReady}
              onClick={startProcessing}
            >
              Try again
            </button>
          )}{" "}
          <small>Support reference: {job.supportId}</small>{" "}
          <button
            type="button"
            className="text-button report-problem"
            onClick={() =>
              openFeedback({
                kind: "problem",
                category: "processing_failed",
                projectId: id,
                context: {
                  jobId: job.id,
                  supportId: job.supportId,
                  errorCode: job.errorCode ?? undefined,
                  stage: "transcription",
                },
              })
            }
          >
            Report this problem
          </button>
        </aside>
      )}
      {appearanceStatus === "error" && (
        <div className="desk-prompt" role="alert">
          {appearanceError}{" "}
          <button
            type="button"
            className="text-button"
            onClick={queueAppearanceSave}
          >
            Retry saving style
          </button>
        </div>
      )}
      <div
        className="desk-layout"
        data-preview-large={previewEnlarged || undefined}
      >
        <div className="desk-tools">
          <nav className="desk-tabs" aria-label="Project workspace">
            {tabs
              .filter((tab) => tab.id === "captions" || !playableMedia?.audio)
              .map(({ id, label, Icon, panel }) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={activeTool === id}
                  aria-controls={panel}
                  onClick={() => openTool(id)}
                >
                  <Icon size={17} aria-hidden="true" />
                  {label}
                </button>
              ))}
          </nav>
          <section
            id="caption-editor"
            hidden={activeTool !== "captions"}
            className="desk-panel text-panel"
            aria-labelledby="text-panel-title"
          >
            <div className="panel-intro">
              <div className="panel-title">
                <h2 id="text-panel-title">
                  {track ? "Caption text" : "Transcript"}
                </h2>
                {track && (
                  <span className="line-count">
                    {cues.length} {cues.length === 1 ? "line" : "lines"}
                  </span>
                )}
              </div>
              {track && <p>Edit a line or select its time to adjust it.</p>}
            </div>
            {track && (
              <div className="track-toolbar">
                <label>
                  <span className="track-label">Caption track</span>
                  <span className="track-picker">
                    <select
                      aria-label="Caption track"
                      value={track.id}
                      disabled={busy}
                      onChange={(e) => switchTrack(e.target.value)}
                    >
                      {tracks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {outputLabel(t.variant)} · v{t.version}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={15} aria-hidden="true" />
                  </span>
                </label>
                <button
                  type="button"
                  className={dirty ? "save-edits" : "save-edits secondary"}
                  aria-label="Save caption changes"
                  disabled={!dirty || busy}
                  onClick={save}
                >
                  <Save size={15} aria-hidden="true" />
                  Save edits
                </button>
              </div>
            )}
            {(dirty || saved === "Caption changes saved.") && (
              <small className="edit-feedback" role="status">
                {dirty ? "Unsaved caption edits" : saved}
              </small>
            )}
            {!track &&
              job?.state === "partial_ready" &&
              failure &&
              recoveryLink && (
                <div className="cue-feedback" role="status">
                  <strong>{failure.title}</strong>
                  <p>{failure.detail}</p>
                  <Link href={recoveryLink.href}>{recoveryLink.label}</Link>
                  {" · "}
                  <span>Support reference: {job.supportId}</span>
                </div>
              )}
            {reviewHint && <p className="cue-feedback">{reviewHint}</p>}
            {track && (
              <>
                {job && settledJobs.includes(job.state) && !failure && (
                  <CaptionQualityPrompt projectId={id} jobId={job.id} />
                )}
                <ProjectCaptionTools
                  key={track.id}
                  cues={cues}
                  busy={busy}
                  hasMedia={!!playableMedia}
                  timeMs={time}
                  durationMs={track.content.mediaDurationMs}
                  onSeek={(ms) => {
                    setTime(ms);
                    setPreviewPosition(
                      cues.find((c) => c.startMs <= ms && ms < c.endMs)
                        ?.position ?? null,
                    );
                  }}
                  onSplit={splitAtPlayhead}
                  onReplace={replaceAll}
                />
                {cues.length === 0 && (
                  <p className="cue-feedback">
                    No timed captions are available to split or join.
                  </p>
                )}
                {editFeedback && (
                  <p className="cue-feedback" role="status">
                    {editFeedback}
                  </p>
                )}
              </>
            )}
            {track ? (
              <ProjectCaptionLines
                cues={cues}
                variant={track.content.variant}
                activePosition={
                  playableMedia ? stageCue?.position : previewCue?.position
                }
                playing={player.current?.paused === false}
                hasMedia={!!playableMedia}
                busy={busy}
                englishFirst={englishFirst}
                onJoin={join}
                onChange={updateCue}
                onSelect={selectCue}
              />
            ) : (
              transcript && (
                <div className="desk-transcript" dir="auto">
                  {transcript.text}
                </div>
              )
            )}
            {transcript && transcript.corrections.length > 0 && (
              <details className="desk-corrections">
                <summary>
                  Suggested text corrections ({transcript.corrections.length})
                </summary>
                {transcript.corrections.map((c) => (
                  <article className="correction" key={c.id}>
                    <p dir="auto">
                      <del>{c.before}</del> <ins>{c.after}</ins>
                    </p>
                    <p>{c.reason}</p>
                    <small>{c.status}</small>
                    <div className="actions">
                      <button
                        className="secondary"
                        disabled={busy || dirty || !transcript.isHead}
                        onClick={() => decision(c.id, "accepted")}
                      >
                        Accept
                      </button>
                      <button
                        className="secondary"
                        disabled={busy || dirty || !transcript.isHead}
                        onClick={() => decision(c.id, "rejected")}
                      >
                        Reject
                      </button>
                    </div>
                  </article>
                ))}
              </details>
            )}
          </section>
          <section
            id="caption-style"
            hidden={activeTool !== "style"}
            className="desk-panel"
            aria-labelledby="style-panel-title"
          >
            <div className="panel-intro">
              <h2 id="style-panel-title">Caption style</h2>
              <p>Choose how captions will look in the finished video.</p>
            </div>
            {activeTool === "style" && (
              <ProjectStyle
                templates={presets}
                selected={selectedPreset}
                placement={placement}
                look={look}
                fonts={fonts ?? {}}
                variant={
                  (track?.content.variant ??
                    "urdu") as Defaults["outputVariant"]
                }
                onLook={changeLook}
                onFonts={changeFonts}
                portrait={portrait}
                canPosition={!!track && !!playableMedia && !playableMedia.audio}
                disabled={busy}
                onStyle={chooseStyle}
                onPlace={changePlacement}
              />
            )}
          </section>
        </div>
        <section
          className="desk-preview"
          id="media-preview"
          aria-labelledby="preview-title"
          onKeyDown={(event) => {
            if (event.key === "Escape" && previewEnlarged) {
              setPreviewEnlarged(false);
              event.currentTarget
                .querySelector<HTMLButtonElement>(".enlarge-preview")
                ?.focus();
            }
          }}
        >
          <header className="preview-heading">
            <h2 id="preview-title">
              {playableMedia?.audio ? <Music2 size={17} /> : <Film size={17} />}
              {playableMedia?.audio ? "Audio preview" : "Video preview"}
            </h2>
            {mediaDimensions && (
              <span className="source-size">
                {mediaDimensions.width} × {mediaDimensions.height}
              </span>
            )}
            <div className="preview-view-actions">
              <button
                type="button"
                className="enlarge-preview"
                aria-pressed={previewEnlarged}
                aria-label={
                  previewEnlarged ? "Back to editor" : "Enlarge preview"
                }
                onClick={() => {
                  setPreviewCollapsed(false);
                  setPreviewEnlarged(!previewEnlarged);
                }}
              >
                {previewEnlarged ? (
                  <Minimize2 size={16} />
                ) : (
                  <Maximize2 size={16} />
                )}
                <span>{previewEnlarged ? "Back to editor" : "Enlarge"}</span>
              </button>
              <button
                type="button"
                className="preview-toggle"
                aria-expanded={!previewCollapsed}
                aria-controls="preview-player"
                onClick={() => {
                  setPreviewCollapsed((v) => !v);
                  setPreviewEnlarged(false);
                }}
              >
                {previewCollapsed ? (
                  <PanelTopOpen size={16} />
                ) : (
                  <PanelTopClose size={16} />
                )}
                {previewCollapsed ? "Show" : "Hide"}
                <span className="sr-only"> preview</span>
              </button>
            </div>
          </header>
          <div className="preview-player" id="preview-player">
            <div className="preview-matte">
              {playableMedia ? (
                <CaptionStage
                  src={playableMedia.url}
                  audio={playableMedia.audio}
                  controls={playableMedia.audio}
                  template={previewPreset}
                  lines={stageCue ? stageCue.text.split("\n") : []}
                  bilingual={track?.content.variant === "bilingual"}
                  cues={cues}
                  cue={stageCue}
                  playheadMs={time}
                  maxRenderHeight={
                    renderPreflight?.maxRenderHeight ??
                    renderPlan?.maxRenderHeight
                  }
                  outputFrame={
                    currentRender &&
                    currentRender.width > 0 &&
                    currentRender.height > 0
                      ? {
                          width: currentRender.width,
                          height: currentRender.height,
                        }
                      : renderPreflight?.geometry
                  }
                  placement={placement}
                  fonts={fonts}
                  onPlacementChange={track ? changePlacement : undefined}
                  playerRef={(element: HTMLMediaElement | null) => {
                    player.current = element;
                  }}
                  onTimeUpdate={(ms) => {
                    previewRetries.current = 0;
                    setTime(ms);
                  }}
                  onLoadedMetadata={(media) => {
                    if (resumeAt.current)
                      media.currentTime = resumeAt.current / 1000;
                    resumeAt.current = 0;
                    if (media instanceof HTMLVideoElement && media.videoWidth)
                      setMediaDimensions({
                        width: media.videoWidth,
                        height: media.videoHeight,
                        durationMs: media.duration * 1000,
                      });
                    setPortrait(
                      media instanceof HTMLVideoElement &&
                        media.videoHeight > media.videoWidth,
                    );
                  }}
                  onError={() => {
                    // A lapsed signed URL: fetch a fresh one and resume.
                    if (previewRetries.current < 2) {
                      previewRetries.current += 1;
                      resumeAt.current = time;
                      void loadPreview();
                    } else setPreviewState("error");
                  }}
                />
              ) : (
                <div className="editor-player-frame preview-empty">
                  <div className="preview-placeholder" role="status">
                    <Film size={24} aria-hidden="true" />
                    {previewState === "loading" ? (
                      <small>Loading your recording…</small>
                    ) : previewState === "pending" ? (
                      <small>
                        Your recording will appear here once the upload
                        finishes.
                      </small>
                    ) : previewState === "expired" ? (
                      <small>
                        The original recording was removed after its retention
                        period. Captions and exports remain available.
                      </small>
                    ) : (
                      <>
                        <small>The recording could not be loaded.</small>
                        <button
                          className="secondary"
                          type="button"
                          onClick={() => {
                            previewRetries.current = 0;
                            setPreviewState("loading");
                            void loadPreview();
                          }}
                        >
                          <RefreshCw size={17} aria-hidden="true" /> Try again
                        </button>
                      </>
                    )}
                  </div>
                  {previewCue && previewPreset && (
                    <div
                      className="local-caption template-overlay"
                      data-band={
                        previewPreset.style?.boxStyle === "band" || undefined
                      }
                      style={templateFrame(previewPreset)}
                    >
                      {previewCue.text.split("\n").map((line, index) => (
                        <TemplateLine
                          key={index}
                          template={previewPreset}
                          text={line}
                          dir="auto"
                          lang={
                            /\p{Script=Arabic}/u.test(line) ? "ur" : undefined
                          }
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            {playableMedia && !playableMedia.audio && (
              <StageTransport
                media={player}
                source={playableMedia.url}
                cues={cues}
              />
            )}
            {!playableMedia?.audio && (
              <footer className="preview-footer">
                <div>
                  <Captions size={16} aria-hidden="true" />
                  <strong>
                    {previewPreset ? templateLabel(previewPreset) : "Captions"}
                  </strong>
                  {track && (
                    <span> · {outputLabel(track.content.variant)}</span>
                  )}
                </div>
                {appearanceStatus === "saving" ? (
                  <span role="status">Saving style…</span>
                ) : (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      openTool("style");
                      requestAnimationFrame(() =>
                        document
                          .querySelector<HTMLButtonElement>(
                            '.desk-tabs button[aria-pressed="true"]',
                          )
                          ?.focus({ preventScroll: true }),
                      );
                    }}
                  >
                    <Palette size={14} />
                    Edit style
                  </button>
                )}
              </footer>
            )}
          </div>
        </section>
      </div>
      <dialog
        id="editor-exports"
        className="desk-dialog export-dialog"
        ref={exportDialog}
        aria-labelledby="export-panel-title"
        onClose={() => {
          setExportOpen(false);
          if (location.hash === "#editor-exports")
            window.history.replaceState(
              window.history.state,
              "",
              activeTool === "style" ? "#caption-style" : "#caption-editor",
            );
        }}
      >
        <div className="dialog-title">
          <h2 id="export-panel-title">Export project</h2>
          <form method="dialog">
            <button
              className="desk-menu"
              type="submit"
              aria-label="Close export"
            >
              <X size={18} />
            </button>
          </form>
        </div>
        {error && (
          <p role="alert" className="desk-prompt">
            {error}
          </p>
        )}
        <ProjectExports
          preflight={previewState === "expired" ? null : preflight}
          timingReady={track?.content.timingReady ?? false}
          durationMs={track?.content.mediaDurationMs ?? 0}
          canPrepareFiles={!!track || !!transcriptVariant}
          render={render}
          renderExpired={renderExpired}
          current={!!currentRender}
          busy={busy}
          dirty={dirty}
          videoBlock={videoBlock}
          files={visibleFiles}
          selectedStyle={
            previewPreset ? templateLabel(previewPreset) : "Selected style"
          }
          renderedStyle={renderedStyle}
          onWatch={watchFinal}
          onEdit={() => {
            exportDialog.current?.close();
            openTool("captions");
            requestAnimationFrame(() =>
              document.querySelector<HTMLButtonElement>(".save-edits")?.focus(),
            );
          }}
          onRender={renderVideo}
          onFiles={exports}
          download={download}
          onCancel={() =>
            render &&
            action(async () =>
              setRender(
                await api<Render>(
                  "/v1/renders/" + render.id + "/cancel",
                  mutation("POST", {}, crypto.randomUUID()),
                ),
              ),
            )
          }
        />
      </dialog>
      {watching && (
        <FinalVideoReview
          key={watching.id}
          renderId={watching.id}
          styleLabel={watching.style}
          onClose={() => {
            setWatching(null);
            requestAnimationFrame(() => watchButton.current?.focus());
          }}
        />
      )}
      <dialog
        className="desk-dialog"
        ref={detailDialog}
        aria-labelledby="detail-dialog-title"
        onClose={() => setRemove(false)}
      >
        <div className="dialog-title">
          <h2 id="detail-dialog-title">Project details</h2>
          <form method="dialog">
            <button
              type="submit"
              className="desk-menu"
              aria-label="Close project details"
            >
              <X size={18} />
            </button>
          </form>
        </div>
        {projectDetails}
        {deleteProject}
      </dialog>
    </div>
  );
}
