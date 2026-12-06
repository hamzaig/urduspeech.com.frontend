"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Film,
  Languages,
  LoaderCircle,
  Paintbrush,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Type,
  UploadCloud,
  Wand2,
} from "lucide-react";
import { api, ApiError, mutation, explain } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import type { AudioTrackStatus, Defaults, JobStatusV1 } from "@/lib/contracts";
import {
  Mp4Preflight,
  type Mp4PreflightProps,
} from "@/components/mp4-preflight";
import { variants, type Preset } from "@/components/output-options";
import {
  CaptionStage,
  PlacementControls,
  StageTransport,
  defaultPlacement,
  type CaptionPlacement,
} from "@/components/caption-stage";
import { TemplateBrowser } from "@/components/template-browser";
import { applyLook } from "@/lib/caption-look";
import { CaptionCustomize } from "@/components/caption-customize";
import { FontPicker } from "@/components/font-picker";
import { WizardRail, type RailStep } from "@/components/wizard-steps";
import { outputLabel } from "@/components/output-options";
import {
  CAPTION_FONTS,
  DEFAULT_FONTS,
  type CaptionFontChoice,
} from "@/lib/caption-fonts";
import {
  MediaReadiness,
  type MediaCheckPhase,
} from "@/components/media-readiness";
import { ErrorNotice } from "@/components/common";
import { MINUTE_CANCELLATION } from "@/lib/plans";

/** Sample captions shown on the customer's own video before generation. */
const SAMPLE = {
  urdu: "یہ آپ کے کیپشن کا نمونہ ہے",
  romanUrdu: "Yeh aap ke caption ka namoona hai",
  english: "This is how your captions will look",
} as const;

export function sampleLines(options: Defaults): string[] {
  if (options.outputVariant !== "bilingual")
    return [SAMPLE[options.outputVariant]];
  return options.bilingualOrder === "english-first"
    ? [SAMPLE.english, SAMPLE.urdu]
    : [SAMPLE.urdu, SAMPLE.english];
}

type Preview = { url: string; audio: boolean };

/** Poll the storage preview until the upload has been verified. */
export function useProjectPreview(projectId: string) {
  const [preview, setPreview] = useState<Preview | null>(null),
    [state, setState] = useState<"waiting" | "ready" | "expired" | "error">(
      "waiting",
    ),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const result = await api<{ url: string; kind: "video" | "audio" }>(
          `/v1/projects/${projectId}/preview`,
        );
        if (!live) return;
        setPreview({ url: result.url, audio: result.kind === "audio" });
        setState("ready");
      } catch (e) {
        if (!live) return;
        if (e instanceof ApiError && e.status === 409) {
          setState("waiting");
          timer = setTimeout(load, 3000);
        } else
          setState(
            e instanceof ApiError && e.status === 410 ? "expired" : "error",
          );
      }
    };
    void load();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [projectId, attempt]);
  return {
    preview,
    state,
    // A playback error usually means the signed URL lapsed: fetch a fresh one
    // twice, then report that this browser cannot play the recording.
    reload: () => {
      setPreview(null);
      if (attempt >= 2) {
        setState("error");
        return;
      }
      setState("waiting");
      setAttempt((n) => n + 1);
    },
  };
}

type Step = 1 | 2 | 3 | 4 | 5 | 6;
const LAST_STEP = 6;

type Draft = {
  /** 2 since the Customize step (4) was added; older drafts lack it. */
  version?: 2;
  step: Step;
  options: Defaults;
  fonts: CaptionFontChoice;
  placement: CaptionPlacement | null;
};
const draftKey = (projectId: string) => `urduspeech-wizard:${projectId}`;
/** A saved wizard draft for this project, if this browser has one. */
function readDraft(projectId: string): Draft | null {
  try {
    const value = JSON.parse(
      window.localStorage.getItem(draftKey(projectId)) ?? "null",
    ) as Draft | null;
    if (!value || ![1, 2, 3, 4, 5, 6].includes(value.step) || !value.options)
      return null;
    // A draft from before the Customize step: Options and Generate moved on.
    if (value.version !== 2 && value.step >= 4)
      return { ...value, version: 2, step: (value.step + 1) as Step };
    return value;
  } catch {
    return null;
  }
}
function writeDraft(projectId: string, draft: Draft) {
  try {
    window.localStorage.setItem(draftKey(projectId), JSON.stringify(draft));
  } catch {
    // Private mode or full storage: the wizard still works, just unsaved.
  }
}
function clearDraft(projectId: string) {
  try {
    window.localStorage.removeItem(draftKey(projectId));
  } catch {
    // Nothing to clear.
  }
}
const STEP_TITLES: Record<Step, { title: string; help: string }> = {
  1: {
    title: "Which captions?",
    help: "Choose the language and script for your captions.",
  },
  2: {
    title: "Choose a font",
    help: "Pick how the letters look. The preview uses your choice.",
  },
  3: {
    title: "Choose a style",
    help: "Pick a caption style. On the preview you can drag the caption to move it and drag its corner to resize it.",
  },
  4: {
    title: "Customize the look",
    help: "Change the colour, outline, line spacing, background and animation. Changing the animation plays it on the preview.",
  },
  5: {
    title: "Caption options",
    help: "Both are on by default. You can switch them off.",
  },
  6: {
    title: "Ready to generate",
    help: "Check your choices, then generate your captions.",
  },
};

/**
 * Wizard steps 2-7 after upload: captions -> font -> style -> customize ->
 * options -> generate. A sample caption plays on the uploaded video (streamed from S3)
 * in the current choices. Generate saves everything to the project and
 * starts processing; editing continues on the project page.
 */
export function CaptionChoiceStep({
  projectId,
  presets,
  initial,
  plan,
}: {
  projectId: string;
  presets: Preset[];
  initial: Defaults;
  plan?: Mp4PreflightProps["plan"];
}) {
  const router = useRouter();
  // Refreshing the page keeps the customer on the same step with the same
  // choices: the draft lives in this browser until captions are generated.
  const [draft] = useState(() => readDraft(projectId));
  const [showPreview, setShowPreview] = useState(false);
  const [step, setStep] = useState<Step>(draft?.step ?? 1);
  // AI correction and automatic MP4 are on by default in the wizard.
  const [options, setOptions] = useState<Defaults>(
    () =>
      draft?.options ?? {
        ...initial,
        correctionEnabled: true,
        autoEmbed: true,
        captionPresetVersionId:
          initial.captionPresetVersionId ?? presets[0]?.id ?? null,
      },
  );
  const [fonts, setFonts] = useState<CaptionFontChoice>(
    () => draft?.fonts ?? initial.captionFonts ?? {},
  );
  const [placement, setPlacement] = useState<CaptionPlacement | null>(() =>
    draft ? draft.placement : (initial.captionPlacement ?? null),
  );
  useEffect(() => {
    writeDraft(projectId, { version: 2, step, options, fonts, placement });
  }, [projectId, step, options, fonts, placement]);
  const [mediaPhase, setMediaPhase] = useState<MediaCheckPhase>("verifying"),
    [saveDefault, setSaveDefault] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [time, setTime] = useState(0),
    [portrait, setPortrait] = useState(false);
  const processKey = useRef(crypto.randomUUID());
  const mediaReady = mediaPhase === "ready";
  const checking = mediaPhase === "verifying" || mediaPhase === "reading";
  const checkLabel =
    mediaPhase === "choose"
      ? "Select an audio track"
      : mediaPhase === "rejected"
        ? "Upload needs attention"
        : checking
          ? "Checking upload…"
          : "Check your upload";
  const player = useRef<HTMLMediaElement | null>(null);
  const [renderPreflight, setRenderPreflight] =
    useState<AudioTrackStatus["renderPreflight"]>();
  const [sourceFrame, setSourceFrame] = useState<{
    width: number;
    height: number;
    durationMs: number;
  } | null>(null);
  const { preview, state, reload } = useProjectPreview(projectId);
  const template =
    presets.find(({ id }) => id === options.captionPresetVersionId) ??
    presets[0];

  function set<K extends keyof Defaults>(key: K, value: Defaults[K]) {
    setOptions((old) => {
      const next = { ...old, [key]: value };
      if (key === "outputVariant") {
        if (value === "bilingual") {
          next.bilingualOrder = old.bilingualOrder ?? "urdu-first";
          next.bilingualLayout = "stacked";
        } else {
          delete next.bilingualOrder;
          delete next.bilingualLayout;
        }
      }
      return next;
    });
  }

  async function generate() {
    setBusy(true);
    setError("");
    try {
      const settings = {
        ...options,
        captionFonts: Object.keys(fonts).length ? fonts : null,
        captionPlacement: placement,
      };
      await api(`/v1/projects/${projectId}`, mutation("PATCH", { settings }));
      if (saveDefault) {
        const { captionPlacement: _p, ...defaults } = settings;
        void _p;
        await api("/v1/me/defaults", mutation("PATCH", defaults));
      }
      await api<JobStatusV1>(
        `/v1/projects/${projectId}/process`,
        mutation("POST", {}, processKey.current),
      );
      trackEvent("captions_generation_started", {
        output_variant: options.outputVariant,
      });
      clearDraft(projectId);
      router.push(`/studio/projects/${projectId}?step=generate`);
    } catch (e) {
      setError(explain(e));
      setBusy(false);
    }
  }

  const fontLabel = (script: "urdu" | "latin") =>
    CAPTION_FONTS.find((f) => f.id === (fonts[script] ?? DEFAULT_FONTS[script]))
      ?.label ?? "";
  const usesUrdu =
    options.outputVariant === "urdu" || options.outputVariant === "bilingual";
  const usesLatin = options.outputVariant !== "urdu";
  const fontSummary = [
    usesUrdu && fontLabel("urdu"),
    usesLatin && fontLabel("latin"),
  ]
    .filter(Boolean)
    .join(" + ");
  const styleLabel = template?.label ?? template?.name ?? "Default";
  const lookChanges = Object.keys(options.captionLook ?? {}).length;
  const rail: RailStep[] = [
    { label: "Upload", detail: "Done", icon: UploadCloud },
    {
      label: "Captions",
      detail: outputLabel(options.outputVariant),
      icon: Languages,
    },
    { label: "Font", detail: fontSummary, icon: Type },
    { label: "Style", detail: styleLabel, icon: Palette },
    {
      label: "Customize",
      detail: lookChanges
        ? lookChanges + (lookChanges === 1 ? " change" : " changes")
        : "Template look",
      icon: Paintbrush,
    },
    {
      label: "Options",
      detail: `AI fix ${options.correctionEnabled ? "on" : "off"} · MP4 ${options.autoEmbed ? "on" : "off"}`,
      icon: SlidersHorizontal,
    },
    {
      label: "Generate",
      detail: mediaReady ? "Ready to start" : checkLabel,
      icon: Sparkles,
    },
  ];
  const StepIcon = rail[step]!.icon;
  // Loop the sample's karaoke highlight over a two-second cycle.
  const cycle = (time % 2000) / 2000;
  return (
    <div className="wizard-shell" data-show-preview={showPreview}>
      <button
        type="button"
        className="wizard-view-switch secondary"
        aria-expanded={showPreview}
        aria-controls="wizard-live-preview"
        onClick={() => setShowPreview(!showPreview)}
      >
        {showPreview ? "Back to choices" : "View sample on video"}
      </button>
      <WizardRail
        steps={rail}
        current={step}
        onSelect={(index) => index > 0 && setStep(index as Step)}
      />
      <section
        className="wizard-card wizard-main"
        aria-labelledby="wizard-options-title"
      >
        <header className="wizard-head">
          <span className="wizard-head-icon" aria-hidden="true">
            <StepIcon size={20} />
          </span>
          <div>
            <h2 id="wizard-options-title">{STEP_TITLES[step].title}</h2>
            <p>{STEP_TITLES[step].help}</p>
          </div>
        </header>
        <div key={step} className="wizard-body">
          {error && <ErrorNotice message={error} />}
          {step === 1 && (
            <>
              <div
                className="variant-choices"
                role="radiogroup"
                aria-label="Captions"
              >
                {variants.map((v) => (
                  <label className="variant-choice" key={v.id}>
                    <input
                      type="radio"
                      name="wizard-variant"
                      value={v.id}
                      checked={options.outputVariant === v.id}
                      onChange={() => set("outputVariant", v.id)}
                    />
                    <span className="variant-choice-text">
                      <strong>{v.label}</strong>
                      <small>{v.description}</small>
                    </span>
                    <span className="variant-choice-mark" aria-hidden="true">
                      <Check size={13} />
                    </span>
                  </label>
                ))}
              </div>
              {options.outputVariant === "bilingual" && (
                <div className="wizard-subchoice">
                  <span className="wizard-subchoice-label">
                    First caption line
                  </span>
                  <div
                    className="segmented"
                    role="radiogroup"
                    aria-label="First caption line"
                  >
                    {(["urdu-first", "english-first"] as const).map((order) => (
                      <label key={order} className="segmented-option">
                        <input
                          type="radio"
                          name="wizard-order"
                          checked={
                            (options.bilingualOrder ?? "urdu-first") === order
                          }
                          onChange={() => set("bilingualOrder", order)}
                        />
                        <span>
                          {order === "urdu-first"
                            ? "Urdu first"
                            : "English first"}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          {step === 2 && (
            <FontPicker
              variant={options.outputVariant}
              value={fonts}
              onChange={setFonts}
            />
          )}
          {step === 3 && (
            <fieldset className="field template-field">
              <legend className="visually-hidden">Caption style</legend>
              <TemplateBrowser
                templates={presets}
                value={options.captionPresetVersionId}
                onChange={(id) => id && set("captionPresetVersionId", id)}
                name="wizard-template"
              />
            </fieldset>
          )}
          {step === 4 && template && (
            <CaptionCustomize
              template={template}
              look={options.captionLook ?? null}
              disabled={busy}
              latin={usesLatin}
              open
              onChange={(look) => set("captionLook", look)}
            />
          )}
          {step === 5 && (
            <div className="toggle-list">
              <label className="toggle-row">
                <span className="toggle-icon" aria-hidden="true">
                  <Wand2 size={18} />
                </span>
                <span>
                  <strong>AI text correction</strong>
                  <small>
                    Suggest and safely apply text corrections. You can review
                    changes later.
                  </small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={options.correctionEnabled}
                  onChange={(e) => set("correctionEnabled", e.target.checked)}
                />
              </label>
              <label className="toggle-row">
                <span className="toggle-icon" aria-hidden="true">
                  <Film size={18} />
                </span>
                <span>
                  <strong>Automatically embed captions</strong>
                  <small>
                    For videos, create the captioned MP4 as soon as captions are
                    ready.
                  </small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={options.autoEmbed}
                  onChange={(e) => set("autoEmbed", e.target.checked)}
                />
              </label>
            </div>
          )}
          {step === LAST_STEP && (
            <>
              <dl className="wizard-summary">
                {rail.slice(1, LAST_STEP).map((item, index) => (
                  <div key={item.label}>
                    <dt>
                      <item.icon size={16} aria-hidden="true" />
                      {item.label}
                    </dt>
                    <dd>{item.detail}</dd>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setStep((index + 1) as Step)}
                    >
                      Change
                    </button>
                  </div>
                ))}
              </dl>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={saveDefault}
                  disabled={busy}
                  onChange={(e) => setSaveDefault(e.target.checked)}
                />
                Make these choices my defaults for future uploads
              </label>
              <p className="field-help" id="generate-minute-policy">
                {MINUTE_CANCELLATION}
              </p>
            </>
          )}
          {step >= 5 && options.autoEmbed && (
            <Mp4Preflight
              automatic
              details={renderPreflight}
              plan={plan}
              sourceFrame={sourceFrame}
              durationMs={sourceFrame?.durationMs}
              audioOnly={preview?.audio}
            />
          )}
        </div>
        <MediaReadiness
          projectId={projectId}
          onPhaseChange={setMediaPhase}
          onRenderPreflightChange={setRenderPreflight}
        />
        <footer className="wizard-foot">
          {step > 1 ? (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setStep((s) => (s - 1) as Step)}
            >
              <ArrowLeft size={16} aria-hidden="true" /> Back
            </button>
          ) : (
            <span />
          )}
          {step < LAST_STEP ? (
            <button onClick={() => setStep((s) => (s + 1) as Step)}>
              Next: {rail[step + 1]!.label}{" "}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ) : (
            <button
              onClick={generate}
              disabled={busy || !mediaReady}
              aria-describedby="generate-minute-policy"
            >
              {busy || checking ? (
                <LoaderCircle size={18} className="spin" aria-hidden="true" />
              ) : (
                <Sparkles size={18} aria-hidden="true" />
              )}
              {busy
                ? "Starting…"
                : mediaReady
                  ? "Generate captions"
                  : checking
                    ? "Waiting for upload check…"
                    : checkLabel}
            </button>
          )}
        </footer>
      </section>
      <aside
        id="wizard-live-preview"
        className="wizard-card wizard-preview"
        aria-labelledby="wizard-preview-title"
      >
        <header className="wizard-preview-head">
          <h2 id="wizard-preview-title">Live preview</h2>
          <span className="wizard-pill">Sample text</span>
        </header>
        {preview ? (
          <>
            <CaptionStage
              src={preview.url}
              audio={preview.audio}
              // A saved default look carries over to this project; show it.
              template={template && applyLook(template, options.captionLook)}
              lines={sampleLines(options)}
              bilingual={options.outputVariant === "bilingual"}
              time={cycle}
              maxRenderHeight={
                renderPreflight?.maxRenderHeight ?? plan?.maxRenderHeight
              }
              outputFrame={renderPreflight?.geometry}
              fonts={fonts}
              placement={placement}
              onPlacementChange={setPlacement}
              playerRef={player}
              controls={preview.audio}
              coach
              onTimeUpdate={setTime}
              onError={reload}
              onLoadedMetadata={(media) => {
                const video = media instanceof HTMLVideoElement ? media : null;
                setPortrait(!!video && video.videoHeight > video.videoWidth);
                setSourceFrame(
                  video
                    ? {
                        width: video.videoWidth,
                        height: video.videoHeight,
                        durationMs: video.duration * 1000,
                      }
                    : null,
                );
              }}
            />
            {!preview.audio && (
              <>
                <StageTransport media={player} source={preview.url} />
                <PlacementControls
                  placement={placement}
                  fallback={defaultPlacement(template, portrait)}
                  onChange={setPlacement}
                />
              </>
            )}
          </>
        ) : (
          <div className="wizard-stage-wait" role="status">
            {state === "expired"
              ? "This recording is no longer stored."
              : state === "error"
                ? "This browser could not play the recording. You can still continue; captions are generated on our servers."
                : "Getting your video ready for preview…"}
          </div>
        )}
        <p className="wizard-note">
          The MP4 uses the same font, style, position and size. Your real
          captions replace the sample text after generation.
        </p>
      </aside>
    </div>
  );
}
