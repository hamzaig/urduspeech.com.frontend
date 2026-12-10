"use client";

import { useId } from "react";
import { Bold, ChevronDown, Italic, Palette, RotateCcw } from "lucide-react";
import type { CaptionTemplate } from "@/components/caption-template";
import {
  applyLook,
  changeLook,
  KARAOKE_DEFAULT_COLOR,
  templateBaseStyle,
  type CaptionLook,
} from "@/lib/caption-look";

const TEXT_COLORS = [
  "#FFFFFF",
  "#FFE14D",
  "#FFD54F",
  "#7CF29C",
  "#6FD3FF",
  "#FF7A7A",
  "#FF8AD8",
  "#111111",
];
const DARK_COLORS = [
  "#000000",
  "#263238",
  "#1B1F3B",
  "#A8282F",
  "#0B6E4F",
  "#FFFFFF",
  "#FFE14D",
];

function Swatches({
  label,
  value,
  colors,
  onPick,
}: {
  label: string;
  value: string;
  colors: string[];
  onPick: (hex: string) => void;
}) {
  const current = value.toUpperCase();
  return (
    <div className="look-swatches" role="group" aria-label={label}>
      {colors.map((hex) => (
        <button
          type="button"
          key={hex}
          className="look-swatch"
          aria-label={label + " " + hex}
          aria-pressed={current === hex}
          style={{ background: hex }}
          onClick={() => onPick(hex)}
        />
      ))}
      <label className="look-custom">
        <span className="sr-only">{label}: custom colour</span>
        <input
          type="color"
          value={current.toLowerCase()}
          onChange={(event) => onPick(event.target.value.toUpperCase())}
        />
      </label>
    </div>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onPick: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="appearance-row">
      <span id={id}>{label}</span>
      <div className="position-buttons" role="group" aria-labelledby={id}>
        {options.map(([option, text]) => (
          <button
            type="button"
            key={option}
            aria-pressed={value === option}
            onClick={() => onPick(option)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Slider({
  label,
  value,
  min = 0,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="appearance-row look-slider">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output htmlFor={id}>{format(value)}</output>
    </div>
  );
}

/**
 * Customer changes on top of the selected template: colour, weight, outline,
 * shadow, background and animation. The preview and the MP4 both draw the
 * template with these changes applied.
 */
export function CaptionCustomize({
  template,
  look,
  disabled,
  latin,
  open,
  onChange,
}: {
  template: CaptionTemplate;
  look: CaptionLook | null;
  disabled: boolean;
  /** The track has English or Roman Urdu lines (italic and capitals apply). */
  latin: boolean;
  /** Start expanded (the upload wizard's Customize step). */
  open?: boolean;
  onChange: (look: CaptionLook | null) => void;
}) {
  const shown = applyLook(template, look);
  // An untouched original preset has no extended style of its own.
  const style = shown.style ?? templateBaseStyle(template);
  const bold = style.bold;
  const set = <K extends keyof CaptionLook>(key: K, value: CaptionLook[K]) =>
    onChange(changeLook(template, look, key, value));
  const changed = look ? Object.keys(look).length : 0;
  const opacity = Math.round((1 - style.boxAlpha / 255) * 100);
  return (
    <details className="placement-disclosure look-disclosure" open={open}>
      <summary>
        <Palette size={16} aria-hidden="true" />
        <strong>Customize</strong>
        <span>{changed ? changed + " changed" : "Template look"}</span>
        <ChevronDown size={15} />
      </summary>
      <fieldset className="appearance-controls" disabled={disabled}>
        <legend className="sr-only">Customize the caption look</legend>

        <h3 className="look-heading">Text</h3>
        <div className="appearance-row">
          <span>Colour</span>
          <Swatches
            label="Text colour"
            value={shown.color}
            colors={TEXT_COLORS}
            onPick={(hex) => set("color", hex)}
          />
        </div>
        <div className="appearance-row">
          <span>Style</span>
          <div
            className="position-buttons"
            role="group"
            aria-label="Text style"
          >
            <button
              type="button"
              aria-pressed={bold}
              aria-label="Bold"
              onClick={() => set("bold", !bold)}
            >
              <Bold size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-pressed={!!style.italic}
              aria-label="Italic"
              disabled={!latin}
              onClick={() => set("italic", !style.italic)}
            >
              <Italic size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-pressed={style.latinUppercase}
              aria-label="Capital letters"
              disabled={!latin}
              onClick={() => set("latinUppercase", !style.latinUppercase)}
            >
              AA
            </button>
          </div>
        </div>
        <small>
          {latin
            ? "Italic and capitals apply to English and Roman Urdu lines. Urdu script stays upright."
            : "Italic and capitals need an English or Roman Urdu caption."}
        </small>

        <Slider
          label="Line spacing"
          value={style.lineSpacing ?? 1}
          min={0.6}
          max={2}
          step={0.1}
          format={(v) => (v === 1 ? "Normal" : v.toFixed(1) + "×")}
          onChange={(v) => set("lineSpacing", Math.round(v * 10) / 10)}
        />

        <h3 className="look-heading">Outline &amp; shadow</h3>
        <div className="appearance-row">
          <span>Colour</span>
          <Swatches
            label="Outline colour"
            value={style.outlineColor}
            colors={DARK_COLORS}
            onPick={(hex) => set("outlineColor", hex)}
          />
        </div>
        <Slider
          label="Outline"
          value={style.outlineScale}
          max={4}
          step={0.2}
          format={(v) => (v === 0 ? "Off" : v.toFixed(1))}
          onChange={(v) => set("outlineScale", Math.round(v * 10) / 10)}
        />
        <Slider
          label="Shadow"
          value={style.shadowScale}
          max={3}
          step={0.2}
          format={(v) => (v === 0 ? "Off" : v.toFixed(1))}
          onChange={(v) => set("shadowScale", Math.round(v * 10) / 10)}
        />

        <h3 className="look-heading">Background</h3>
        <Choice
          label="Shape"
          value={style.boxStyle}
          options={
            [
              ["none", "None"],
              ["line", "Box"],
              ["band", "Band"],
            ] as const
          }
          onPick={(value) => set("boxStyle", value)}
        />
        {style.boxStyle !== "none" && (
          <>
            <div className="appearance-row">
              <span>Colour</span>
              <Swatches
                label="Background colour"
                value={style.boxColor}
                colors={DARK_COLORS}
                onPick={(hex) => set("boxColor", hex)}
              />
            </div>
            <Slider
              label="Opacity"
              value={opacity}
              max={100}
              step={5}
              format={(v) => v + "%"}
              onChange={(v) => set("boxAlpha", Math.round((1 - v / 100) * 255))}
            />
          </>
        )}

        <h3 className="look-heading">Animation</h3>
        <Choice
          label="Effect"
          value={style.animation}
          options={
            [
              ["none", "None"],
              ["fade", "Fade"],
              ["pop", "Pop"],
              ["karaoke", "Karaoke"],
            ] as const
          }
          onPick={(value) => set("animation", value)}
        />
        {style.animation === "karaoke" && (
          <div className="appearance-row">
            <span>Word</span>
            <Swatches
              label="Spoken word colour"
              value={style.highlightColor ?? KARAOKE_DEFAULT_COLOR}
              colors={TEXT_COLORS}
              onPick={(hex) => set("highlightColor", hex)}
            />
          </div>
        )}

        <div className="appearance-row">
          <button
            type="button"
            className="text-button"
            disabled={!changed}
            onClick={() => onChange(null)}
          >
            <RotateCcw size={14} />
            Reset to template
          </button>
        </div>
      </fieldset>
    </details>
  );
}
