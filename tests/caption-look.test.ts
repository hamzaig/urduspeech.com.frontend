import test from "node:test";
import assert from "node:assert/strict";
import {
  applyLook,
  changeLook,
  cleanLook,
  sameLook,
} from "../lib/caption-look";
import { sameRenderAppearance } from "../lib/render-appearance";
import type { CaptionTemplate } from "../components/caption-template";

const clean: CaptionTemplate = {
  id: "clean:1",
  name: "clean",
  color: "#FFFFFF",
  box: false,
};
const boxed: CaptionTemplate = {
  ...clean,
  id: "boxed:1",
  name: "boxed",
  box: true,
};
const styled: CaptionTemplate = {
  id: "bold-outline:1",
  name: "bold-outline",
  color: "#FFFFFF",
  box: false,
  style: {
    sizeScale: 1.08,
    bold: true,
    latinUppercase: false,
    outlineColor: "#000000",
    outlineScale: 2.4,
    shadowScale: 0,
    glow: 0,
    boxStyle: "none",
    boxColor: "#000000",
    boxAlpha: 0,
    position: "bottom",
    animation: "none",
    highlightColor: null,
    highlightScale: 1,
  },
};

test("an empty look leaves the template exactly as it is", () => {
  assert.equal(applyLook(clean, null), clean);
  assert.equal(applyLook(styled, {}), styled);
  assert.equal(cleanLook({}), null);
});

test("a look changes only its own fields, as the API does", () => {
  const shown = applyLook(styled, { color: "#FF0000", italic: true });
  assert.equal(shown.color, "#FF0000");
  assert.equal(shown.style?.italic, true);
  assert.equal(shown.style?.outlineScale, 2.4);
  assert.equal(styled.style?.italic, undefined);
});

test("the original presets gain a style, and Boxed keeps its band", () => {
  const shown = applyLook(boxed, { bold: true });
  assert.equal(shown.box, false);
  assert.equal(shown.style?.boxStyle, "band");
  assert.equal(shown.style?.boxColor, "#263238");
  assert.equal(
    applyLook(clean, { animation: "karaoke" }).style?.highlightColor,
    "#FFD54F",
  );
});

test("setting a field back to the template's own value removes it", () => {
  let look = changeLook(styled, null, "bold", false);
  assert.deepEqual(look, { bold: false });
  look = changeLook(styled, look, "color", "#ffe14d");
  assert.deepEqual(look, { color: "#FFE14D", bold: false });
  look = changeLook(styled, look, "bold", true);
  look = changeLook(styled, look, "color", "#ffffff");
  assert.equal(look, null);
  assert.equal(changeLook(clean, null, "italic", false), null);
});

test("a changed look needs a new MP4; an unchanged one does not", () => {
  assert.ok(sameLook(null, {}));
  assert.ok(
    sameLook(
      { bold: true, color: "#FFFFFF" },
      { color: "#FFFFFF", bold: true },
    ),
  );
  assert.ok(sameRenderAppearance(null, null, null, null, null, null));
  // A render from before looks existed reports none.
  assert.ok(sameRenderAppearance(null, null, null, null, undefined, null));
  assert.equal(
    sameRenderAppearance(null, null, null, null, null, { italic: true }),
    false,
  );
  assert.equal(
    sameRenderAppearance(
      null,
      null,
      null,
      null,
      { bold: true },
      { bold: false },
    ),
    false,
  );
});

test("line spacing is a look option: 1 is the template's own, other values tighten or open the gap", async () => {
  const { layoutCaptionPreview } = await import("../lib/caption-preview");
  const plain: CaptionTemplate = {
    id: "clean:1",
    name: "clean",
    color: "#FFFFFF",
    box: false,
  };
  assert.equal(changeLook(plain, null, "lineSpacing", 1), null);
  const look = changeLook(plain, null, "lineSpacing", 1.6);
  assert.deepEqual(cleanLook(look), { lineSpacing: 1.6 });
  const gap = (template: CaptionTemplate) => {
    const { lines } = layoutCaptionPreview({
      frame: { width: 720, height: 1280 },
      template,
      text: "aur premium\nlag raha hai,",
    });
    return lines[1]!.anchorY - lines[0]!.anchorY;
  };
  // Seen in production: two Roman Urdu lines with a whole line of air between them.
  assert.equal(gap(plain), 45);
  assert.equal(gap(applyLook(plain, look)), 72);
  assert.equal(gap(applyLook(plain, { lineSpacing: 0.6 })), 27);
});
