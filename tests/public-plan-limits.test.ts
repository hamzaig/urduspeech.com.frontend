import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Pricing from "../app/pricing/page";
import Methodology from "../app/methodology/page";
import Faq from "../app/faq/page";
import { Plans } from "../components/marketing";
import { ThemeProvider } from "../components/theme-provider";
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  renderMarkdownMirror,
} from "../lib/markdown-mirrors";
import { PLANS, formatUploadLimit } from "../lib/plans";
import { publicDocuments } from "../lib/public-documents";
import { publicGuides } from "../lib/public-guides";
import { verticalPages } from "../lib/public-verticals";
import {
  buildPlanOffers,
  buildWebPageJsonLd,
  publicMetadata,
} from "../lib/seo";

test("public minute guidance explains cancellation, same-upload retries and early failures", () => {
  const documents = [
    ...[Pricing, Methodology, Faq].map((Page) =>
      renderToStaticMarkup(
        createElement(ThemeProvider, { children: createElement(Page) }),
      ),
    ),
    ...["pricing", "methodology", "faq"].map((path) =>
      renderMarkdownMirror([path])!,
    ),
    publicDocuments.terms.sections
      .map(({ body }) => renderToStaticMarkup(body))
      .join(" "),
  ];
  for (const document of documents) {
    assert.match(
      document,
      /cancel during the initial queue or recording check.{0,30}keep your minutes/i,
    );
    assert.match(
      document,
      /preparing audio stage.{0,40}uses the reserved minutes/i,
    );
    assert.match(document, /retry the same upload in this project/i);
    assert.match(document, /transcription fails before.{0,90}return/i);
    assert.doesNotMatch(document, /only (once|when) canonical transcription/i);
  }
});

test("commercial tiers retain their terms and advertise effective upload and MP4 limits", () => {
  assert.deepEqual(
    PLANS.map((p) => [
      p.id,
      p.pricePkr,
      p.minutes,
      p.maxDurationMinutes,
      p.retentionDays,
      p.maxUploadLabel,
      p.maxOutputLabel,
      p.watermark,
    ]),
    [
      ["free", 0, 10, 10, 3, "100 MiB", "100 MiB", true],
      ["starter", 999, 60, 60, 15, "1 GiB", "256 MiB", false],
      ["creator", 2499, 200, 180, 30, "just under 2 GiB", "256 MiB", false],
      ["studio", 5999, 500, 360, 90, "just under 2 GiB", "256 MiB", false],
    ],
  );
  for (const p of PLANS) {
    assert.match(
      p.videoQuality,
      p.watermark
        ? /up to 720p with a watermark/i
        : /original resolution up to 4K without a watermark/i,
    );
  }
});

test("Studio formats the upload-policy byte limit without rounding up", () => {
  assert.equal(formatUploadLimit(104857600), "100 MiB");
  assert.equal(formatUploadLimit(1073741824), "1 GiB");
  assert.equal(formatUploadLimit(2147479552), "just under 2 GiB");
  assert.equal(formatUploadLimit(2147479552, "ur"), "2 GiB سے ذرا کم");
  assert.equal(formatUploadLimit(104857601), "104,857,601 bytes");
});

test("each row of the public pricing table pairs its effective upload with its own MP4 limit", () => {
  const page = renderToStaticMarkup(
    createElement(ThemeProvider, { children: createElement(Pricing) }),
  );
  const rows = page.match(/<tr><th scope="row">[^]*?<\/tr>/g) ?? [];
  assert.match(page, /saved source recording from S3/);
  assert.doesNotMatch(page, /local recording playback|original[- ]quality/i);
  assert.equal(rows.length, PLANS.length);
  for (const [index, plan] of PLANS.entries()) {
    const row = rows[index];
    assert.ok(
      row.includes(plan.name) && row.includes(plan.maxUploadLabel),
      plan.name,
    );
    assert.ok(
      row.includes(`${plan.videoQuality} (max ${plan.maxOutputLabel})`),
      plan.name,
    );
  }
});

test("editorial render advice and comparison mirrors distinguish paid output from source proxy examples", () => {
  for (const slug of [
    "make-urdu-video-captions",
    "subtitle-and-video-exports",
  ]) {
    const guide = publicGuides.find((item) => item.slug === slug)!;
    const text = guide.sections
      .map((section) => renderToStaticMarkup(section.body))
      .join(" ");
    assert.match(text, /original resolution up to 4K without a watermark/);
    assert.match(text, /100 MiB on Free and 256 MiB on paid plans/);
    assert.doesNotMatch(text, /250 MiB|render up to 1080p/i);
  }
  const reels = verticalPages["urdu-captions-for-reels-tiktok"];
  assert.match(
    reels.faqs.map((faq) => renderToStaticMarkup(faq.answer)).join(" "),
    /4K without a watermark/,
  );
  const comparison = renderMarkdownMirror(["compare", "urduspeech-vs-capcut"])!;
  assert.match(comparison, /100 MiB on Free and 256 MiB on paid plans/);
  assert.match(comparison, /original resolution up to 4K/);
  const alternative = renderMarkdownMirror([
    "alternatives",
    "veed-urdu-alternative",
  ])!;
  assert.match(alternative, /100 MiB/);
  assert.doesNotMatch(alternative, /250 MiB|1080p MP4 on paid tiers/);
});

test("social metadata and structured data reference the revised immutable share cards", () => {
  for (const key of ["captions", "pricing"] as const) {
    const page = {
      name: key,
      title: key,
      description: key,
      path: "/" as const,
    };
    const metadata = publicMetadata({ ...page, ogImage: key });
    const images = metadata.openGraph?.images;
    assert.ok(Array.isArray(images));
    const structured = buildWebPageJsonLd({
      ...page,
      primaryImage: `/og/${key}.png`,
    });
    const [card] = images;
    assert.ok(typeof card === "object" && "url" in card);
    assert.equal(card.url, structured.primaryImageOfPage.url);
    assert.ok(new URL(structured.primaryImageOfPage.url).searchParams.has("v"));
  }
});

test("pricing cards, format guide, SEO offers and LLM mirrors publish the same contract", () => {
  const cards = renderToStaticMarkup(createElement(Plans));
  const guide = publicDocuments["supported-formats"].sections
    .map((section) => renderToStaticMarkup(section.body))
    .join(" ");
  const offers = buildPlanOffers()
    .map((offer) => offer.description)
    .join(" ");
  const formats = renderMarkdownMirror(["supported-formats"])!;
  const pricing = renderMarkdownMirror(["pricing"])!;
  for (const content of [
    cards,
    guide,
    offers,
    formats,
    pricing,
    buildLlmsFullTxt(),
  ]) {
    for (const value of [
      /100 MiB/,
      /1 GiB/,
      /just under 2 GiB/i,
      /5 GiB/,
      /720p/,
      /4K/,
      /256 MiB/,
    ]) {
      assert.match(content, value);
    }
  }
  for (const content of [
    buildLlmsTxt(),
    renderMarkdownMirror(["methodology"])!,
    formats,
    pricing,
  ]) {
    assert.match(content, /100 MiB on Free and 256 MiB on paid plans/);
  }
  for (const content of [
    buildLlmsFullTxt(),
    renderMarkdownMirror(["methodology"])!,
  ]) {
    assert.match(content, /saved source recording from S3/);
    assert.doesNotMatch(
      content,
      /zero.upload playback|scrub local recordings/i,
    );
  }
});
