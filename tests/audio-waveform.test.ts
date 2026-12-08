import assert from "node:assert/strict";
import test from "node:test";
import { waveformPeaks } from "../lib/audio-waveform";

test("peaks are normalised to the loudest bar with a square-root curve", () => {
  const quiet = new Float32Array(100).fill(0.01),
    loud = new Float32Array(100).fill(-0.64);
  const peaks = waveformPeaks([Float32Array.from([...quiet, ...loud])], 2);
  assert.equal(peaks.length, 2);
  assert.equal(peaks[1], 1);
  assert.ok(Math.abs(peaks[0] - Math.sqrt(0.01 / 0.64)) < 1e-6);
});

test("the louder channel wins and silence stays flat", () => {
  const left = new Float32Array([0, 0, 0.2, 0.1]),
    right = new Float32Array([0, 0, 0.1, 0.5]);
  assert.deepEqual(waveformPeaks([left, right], 2), [0, 1]);
  assert.deepEqual(waveformPeaks([new Float32Array(8)], 4), [0, 0, 0, 0]);
});

test("more bars than samples still yields one value per bar", () => {
  const peaks = waveformPeaks([new Float32Array([0.5, 1])], 5);
  assert.equal(peaks.length, 5);
  assert.ok(peaks.every((peak) => peak > 0));
  assert.deepEqual(waveformPeaks([], 5), []);
});
