import test from "node:test";
import assert from "node:assert/strict";
import type { Track } from "../lib/contracts";
import {
  captionSavePayload,
  captionProblem,
  editCaptionField,
  countOccurrences,
  joinCaption,
  replaceCaptions,
  splitCaption,
} from "../lib/caption-edits";

type Cue = Track["content"]["cues"][number];
function cue(
  position: number,
  startMs: number,
  endMs: number,
  text: string,
): Cue {
  return {
    position,
    startMs,
    endMs,
    text,
    sourceStart: position * 15,
    sourceEnd: position * 15 + 12,
    confidence: 0.9,
    fallback: false,
    granularity: "phrase",
  };
}
const original = [
  cue(0, 0, 2400, "آج موسم\nToday again"),
  cue(1, 3000, 4600, "بہت اچھا\nVery nice"),
];

test("split and join preserve bilingual row roles in both orders, source ranges and gaps", () => {
  for (const englishFirst of [false, true]) {
    const ordered = (urdu: string, english: string) =>
      englishFirst ? english + "\n" + urdu : urdu + "\n" + english;
    const track = [
      cue(0, 0, 2400, ordered("آج مَوسم", "Today again")),
      original[1],
    ];
    const split = splitCaption(track, 1200, "bilingual", 6000);
    assert.ok("cues" in split);
    assert.deepEqual(
      split.cues.map((c) => [c.position, c.startMs, c.endMs, c.text]),
      [
        [0, 0, 1200, ordered("آج", "Today")],
        [1, 1200, 2400, ordered("مَوسم", "again")],
        [2, 3000, 4600, original[1].text],
      ],
    );
    const joined = joinCaption(split.cues, 0, "bilingual", 6000);
    assert.ok("cues" in joined);
    assert.equal(joined.cues[0].text, track[0].text);
    assert.equal(joined.cues[0].sourceEnd, track[0].sourceEnd);
    assert.equal(captionSavePayload(track, joined.cues), null);
    assert.equal(track[0].endMs, 2400);
  }
});

test("split rejects gaps, edges, short halves, empty captions and an unsplittable language", () => {
  for (const ms of [NaN, -1000, 0, 499, 2100, 2400, 2500, 4600]) {
    assert.ok("error" in splitCaption(original, ms, "bilingual", 6000));
  }
  for (const text of [
    " ",
    "سَلام",
    "آج موسم\n",
    "آج موسم\nHello",
    "آج موسم\na\nb",
  ]) {
    assert.ok(
      "error" in splitCaption([cue(0, 0, 2400, text)], 1000, "bilingual", 6000),
    );
  }
  const single = splitCaption(
    [cue(0, 0, 4000, "پہلا دُوسرا تیسرا چوتھا")],
    3000,
    "urdu",
    6000,
  );
  assert.ok("cues" in single);
  assert.deepEqual(
    single.cues.map((c) => c.text),
    ["پہلا دُوسرا تیسرا", "چوتھا"],
  );
});

test("join uses only the next caption and rejects a missing neighbour or unexportable span", () => {
  const joined = joinCaption(
    original,
    0,
    "bilingual",
    6000,
    "x".repeat(12) + "   " + "y".repeat(12),
  );
  assert.ok("cues" in joined);
  assert.deepEqual(
    [
      joined.cues[0].startMs,
      joined.cues[0].endMs,
      joined.cues[0].text,
      joined.cues[0].sourceEnd,
    ],
    [0, 4600, "آج موسم بہت اچھا\nToday again Very nice", 27],
  );
  assert.ok("error" in joinCaption(original, 1, "bilingual", 6000));
  assert.ok(
    "error" in
      joinCaption(
        [original[0], { ...original[1], endMs: 7100 }],
        0,
        "bilingual",
        8000,
      ),
  );
  assert.ok(
    "error" in
      joinCaption(
        [original[0], { ...original[1], startMs: 2300 }],
        0,
        "bilingual",
        6000,
      ),
  );
});

test("replace all counts literal nonoverlapping occurrences, preserves dollar signs and permits deletion", () => {
  const cues = [
    cue(0, 0, 3000, "آج آج\nA.* A.*"),
    cue(1, 3100, 6000, "کل آج\na.*"),
  ];
  assert.equal(countOccurrences(cues, "آج"), 3);
  assert.equal(countOccurrences(cues, "A.*"), 2);
  assert.equal(countOccurrences(cues, ""), 0);
  assert.equal(countOccurrences([cue(0, 0, 2000, "aaaaa")], "aa"), 2);
  const replaced = replaceCaptions(cues, "A.*", "$&", "bilingual", 6000);
  assert.ok("cues" in replaced);
  assert.deepEqual(
    replaced.cues.map((c) => c.text),
    ["آج آج\n$& $&", "کل آج\na.*"],
  );
  assert.match(replaced.message, /2 occurrences/);
  const deleted = replaceCaptions(cues, ".*", "", "bilingual", 6000);
  assert.ok("cues" in deleted);
  assert.deepEqual(
    deleted.cues.map((c) => c.text),
    ["آج آج\nA A", "کل آج\na"],
  );
  assert.ok("error" in replaceCaptions(cues, "a.*", "", "bilingual", 6000));
  assert.equal(cues[0].text, "آج آج\nA.* A.*");
});

test("save distinguishes compact text edits from changes in cue structure and provenance", () => {
  assert.equal(captionSavePayload(original, original), null);
  assert.deepEqual(
    captionSavePayload(original, [
      original[0],
      { ...original[1], text: "بہت اچھا\nSo nice" },
    ]),
    {
      changes: [
        { position: 1, startMs: 3000, endMs: 4600, text: "بہت اچھا\nSo nice" },
      ],
    },
  );
  assert.deepEqual(captionSavePayload(original, [original[0]]), {
    splices: [{ at: 1, remove: 1, cues: [] }],
  });
  const moved = [original[0], { ...original[1], sourceStart: 4 }];
  assert.deepEqual(captionSavePayload(original, moved), {
    splices: [
      {
        at: 1,
        remove: 1,
        cues: [
          {
            startMs: 3000,
            endMs: 4600,
            text: original[1].text,
            sourceStart: 4,
            sourceEnd: 27,
          },
        ],
      },
    ],
  });
});

test("a known bilingual row keeps both roles during manual edits; a historical single-line row can still be saved", () => {
  const base = cue(0, 0, 2200, "آج موسم\nToday again");
  for (const text of ["\nToday again", "آج موسم\n"]) {
    const draft = editCaptionField(base, "text", text, "bilingual");
    assert.match(
      captionProblem(draft, "bilingual", 6000)?.message ?? "",
      /each language/,
    );
    assert.ok(
      !captionProblem(
        editCaptionField(draft, "text", base.text, "bilingual"),
        "bilingual",
        6000,
      ),
    );
  }
  const legacy = cue(0, 0, 2200, "آج موسم");
  const edited = editCaptionField(legacy, "text", "پرانا متن", "bilingual");
  assert.equal(captionProblem(edited, "bilingual", 6000), undefined);
  assert.deepEqual(captionSavePayload([legacy], [edited]), {
    changes: [{ position: 0, startMs: 0, endMs: 2200, text: "پرانا متن" }],
  });
});

test("joining requires verified source coverage between the two cues, including on a partial track", () => {
  const first = { ...cue(0, 0, 1000, "سلام"), sourceStart: 0, sourceEnd: 4 };
  const second = {
    ...cue(1, 1300, 2300, "شکریہ"),
    sourceStart: 9,
    sourceEnd: 14,
  };
  const partial = joinCaption(
    [first, second],
    0,
    "urdu",
    2500,
    "سلام 21% شکریہ",
  );
  assert.ok("error" in partial && /transcript|timing/i.test(partial.error));
  assert.ok("error" in joinCaption([first, second], 0, "urdu", 2500));
  const ordinary = joinCaption(
    [first, { ...second, sourceStart: 6, sourceEnd: 11 }],
    0,
    "urdu",
    2500,
    "سلام \nشکریہ",
  );
  assert.ok("cues" in ordinary);
  assert.equal(ordinary.cues[0].text, "سلام شکریہ");
});

test("the seventeenth replace leaves 9,000 cues and their compact pending save intact", () => {
  const base = Array.from({ length: 9000 }, (_, i) =>
    cue(i, i * 1200, (i + 1) * 1200, "word0"),
  );
  let draft = base;
  const rules: { find: string; replace: string }[] = [];
  for (let i = 0; i < 16; i++) {
    const find = "word" + i,
      replacement = "word" + (i + 1);
    const result = replaceCaptions(
      draft,
      find,
      replacement,
      "english",
      10800000,
      rules.length,
    );
    assert.ok("cues" in result);
    draft = result.cues;
    rules.push({ find, replace: replacement });
  }
  const before = JSON.stringify(captionSavePayload(base, draft, rules));
  assert.ok(Buffer.byteLength(before) < 1024);
  const stopped = replaceCaptions(
    draft,
    "word16",
    "word17",
    "english",
    10800000,
    rules.length,
  );
  assert.ok("error" in stopped && /save/i.test(stopped.error));
  assert.equal(draft[8999].text, "word16");
  assert.equal(JSON.stringify(captionSavePayload(base, draft, rules)), before);
});

test("a partial overlong bilingual cue can split into two readable captions on its original source span", () => {
  const long = {
    ...cue(
      0,
      0,
      2000,
      "first half fits easily second half fits easily\nhello world",
    ),
    sourceStart: 0,
    sourceEnd: 11,
  };
  const result = splitCaption([long], 1000, "bilingual", 2500);
  assert.ok("cues" in result);
  assert.deepEqual(
    result.cues.map((c) => [
      c.startMs,
      c.endMs,
      c.text,
      c.sourceStart,
      c.sourceEnd,
    ]),
    [
      [0, 1000, "first half fits easily\nhello", 0, 11],
      [1000, 2000, "second half fits easily\nworld", 0, 11],
    ],
  );
});

test("a repaired cue can be saved while another original review cue still needs splitting", async () => {
  const { firstDraftProblem } = await import("../lib/caption-edits");
  const long = "first half fits easily second half fits easily\nhello world";
  const base = [cue(0, 0, 2000, long), cue(1, 2400, 4400, long)];
  const track = {
    cues: base,
    variant: "bilingual",
    mediaDurationMs: 5000,
    timingReady: false,
  };
  const first = splitCaption(base, 1000, "bilingual", 5000);
  assert.ok("cues" in first);
  assert.equal(firstDraftProblem(track, first.cues), undefined);
  const edited = first.cues.map((c, i) =>
    i === 2 ? editCaptionField(c, "text", "oops\n", "bilingual") : c,
  );
  assert.equal(firstDraftProblem(track, edited)?.index, 2);
});
