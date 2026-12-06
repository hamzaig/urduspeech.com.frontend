import type {
  CaptionTemplate,
  CaptionTemplateStyle,
} from "../components/caption-template";

/** Customer changes on top of a caption template (project setting
 * `captionLook`). An absent field keeps the template's own value. */
export type CaptionLook = {
  color?: string;
  bold?: boolean;
  italic?: boolean;
  latinUppercase?: boolean;
  outlineColor?: string;
  outlineScale?: number;
  shadowScale?: number;
  boxStyle?: "none" | "band" | "line";
  boxColor?: string;
  /** 0 opaque … 255 invisible. */
  boxAlpha?: number;
  animation?: "none" | "fade" | "pop" | "karaoke";
  highlightColor?: string;
  /** Gap between caption lines as a multiple of the normal step (0.6–2). */
  lineSpacing?: number;
};

/** What the server uses for a template without its own extended style. */
const BASE_STYLE: CaptionTemplateStyle = {
  sizeScale: 1,
  bold: false,
  latinUppercase: false,
  outlineColor: "#000000",
  outlineScale: 1,
  shadowScale: 0,
  glow: 0,
  boxStyle: "none",
  boxColor: "#000000",
  boxAlpha: 0,
  position: "bottom",
  animation: "none",
  highlightColor: null,
  highlightScale: 1,
};
export const KARAOKE_DEFAULT_COLOR = "#FFD54F";

const keys = [
  "color",
  "bold",
  "italic",
  "latinUppercase",
  "outlineColor",
  "outlineScale",
  "shadowScale",
  "boxStyle",
  "boxColor",
  "boxAlpha",
  "animation",
  "highlightColor",
  "lineSpacing",
] as const;

/** Only the set fields, in a stable order; null when nothing is changed. */
export function cleanLook(look: CaptionLook | null | undefined) {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = look?.[key];
    if (value !== undefined && value !== null) out[key] = value;
  }
  return Object.keys(out).length ? (out as CaptionLook) : null;
}

export function sameLook(
  a: CaptionLook | null | undefined,
  b: CaptionLook | null | undefined,
) {
  return JSON.stringify(cleanLook(a)) === JSON.stringify(cleanLook(b));
}

/** The style a template renders with, whether or not it has an extended one. */
export function templateBaseStyle(
  template: CaptionTemplate,
): CaptionTemplateStyle {
  return (
    template.style ?? {
      ...BASE_STYLE,
      ...(template.box
        ? { boxStyle: "band" as const, boxColor: "#263238" }
        : {}),
    }
  );
}

/** Mirrors applyLook in the API (packages/rendering/src/preset.ts): the
 * template the preview and the MP4 are drawn with. */
export function applyLook<T extends CaptionTemplate>(
  template: T,
  look: CaptionLook | null | undefined,
): T {
  const set = cleanLook(look);
  if (!set) return template;
  const { color, ...rest } = set;
  const style = { ...templateBaseStyle(template), ...rest };
  if (style.animation === "karaoke" && !style.highlightColor)
    style.highlightColor = KARAOKE_DEFAULT_COLOR;
  return { ...template, color: color ?? template.color, box: false, style };
}

/** Change one field; a value equal to the template's own is dropped, so an
 * untouched look stays empty and the template keeps rendering as designed. */
export function changeLook<K extends keyof CaptionLook>(
  template: CaptionTemplate,
  look: CaptionLook | null | undefined,
  key: K,
  value: CaptionLook[K],
): CaptionLook | null {
  const base = templateBaseStyle(template);
  const own =
    key === "color"
      ? template.color
      : key === "italic"
        ? false
        : key === "lineSpacing"
          ? 1
          : (base[key as keyof CaptionTemplateStyle] ?? undefined);
  const next: CaptionLook = { ...look };
  if (
    value === undefined ||
    (typeof value === "string" && typeof own === "string"
      ? value.toUpperCase() === own.toUpperCase()
      : value === own)
  )
    delete next[key];
  else
    next[key] = (
      typeof value === "string" && value.startsWith("#")
        ? value.toUpperCase()
        : value
    ) as CaptionLook[K];
  return cleanLook(next);
}
