import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { CaptionChoiceStep } from "../components/caption-choice-step";
import { initialDefaults } from "../components/output-options";

test("the resumed Options and Generate steps disclose the MP4 cap only when automatic embedding is on", () => {
  const router = {
    back() {},
    forward() {},
    refresh() {},
    push() {},
    replace() {},
    prefetch() {},
    bfcacheId: "test",
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  function wizard(
    step: number,
    autoEmbed: boolean,
    version?: 2,
    presets: { id: string; name: string; color: string; box: boolean }[] = [],
  ) {
    const draft = {
      ...(version ? { version } : {}),
      step,
      options: { ...initialDefaults, autoEmbed },
      fonts: {},
      placement: null,
    };
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { localStorage: { getItem: () => JSON.stringify(draft) } },
    });
    return renderToStaticMarkup(
      createElement(
        AppRouterContext.Provider,
        { value: router },
        createElement(CaptionChoiceStep, {
          projectId: "synthetic-project",
          initial: initialDefaults,
          presets,
          plan: { maxRenderHeight: 720, maxRenderBytes: 104857600 },
        }),
      ),
    );
  }
  try {
    assert.match(
      wizard(4, true),
      /Automatically embed captions[^]*100 MiB[^]*Next/,
    );
    assert.match(wizard(5, true), /100 MiB[^]*Waiting for upload check/);
    assert.doesNotMatch(wizard(5, false), /100 MiB/);
    // Current drafts: step 4 customizes the look, 5 is Options.
    const clean = {
      id: "clean:1",
      name: "clean",
      color: "#FFFFFF",
      box: false,
    };
    const customize = wizard(4, true, 2, [clean]);
    assert.match(customize, /Customize the look/);
    assert.match(customize, /Line spacing[^]*Effect/);
    assert.match(customize, /<details[^>]*open=""/);
    assert.doesNotMatch(customize, /100 MiB/);
    assert.match(wizard(5, true, 2), /Automatically embed captions[^]*100 MiB/);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
