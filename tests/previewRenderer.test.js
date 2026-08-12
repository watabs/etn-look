import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewRenderer } from '../js/previewRenderer.js';

const sampleSource = { id: 'sample-source' };
const sampleResult = { id: 'sample-result' };

function createQueuedRenderer(frames, draws) {
  let nextFrame = 0;
  return createPreviewRenderer({
    process: (source, { adjustments }) => ({ source, adjustments }),
    draw: (processed) => draws.push(processed),
    requestFrame: (callback) => {
      const frame = ++nextFrame;
      frames.set(frame, callback);
      return frame;
    },
    cancelFrame: (frame) => frames.delete(frame),
  });
}

function runQueuedFrames(frames) {
  for (const [frame, callback] of [...frames]) {
    frames.delete(frame);
    callback();
  }
}

function runQueuedFramesInReverse(frames) {
  for (const [frame, callback] of [...frames].reverse()) {
    frames.delete(frame);
    callback();
  }
}

test('strength changes only update layer opacity', () => {
  let processCalls = 0;
  const layer = { style: {} };
  const renderer = createPreviewRenderer({
    process: () => { processCalls += 1; return sampleResult; },
    draw: () => {},
    requestFrame: (callback) => { callback(); return 1; },
    cancelFrame: () => {},
  });

  renderer.setStrength(layer, 37);

  assert.equal(layer.style.opacity, '0.37');
  assert.equal(processCalls, 0);
});

test('adjust changes regenerate ETN100 once for the newest frame', () => {
  const frames = new Map();
  const draws = [];
  const renderer = createQueuedRenderer(frames, draws);
  renderer.setSource(sampleSource);

  renderer.schedule({ contrast: 5 });
  renderer.schedule({ contrast: 18 });
  runQueuedFrames(frames);

  assert.deepEqual(draws.map((entry) => entry.adjustments.contrast), [18]);
  assert.equal(renderer.getRenderCount(), 1);
});

test('an invalidated generation cannot overwrite a newer source', () => {
  const frames = new Map();
  const draws = [];
  const renderer = createQueuedRenderer(frames, draws);
  const oldSource = { id: 'old-source' };
  const newSource = { id: 'new-source' };
  renderer.setSource(oldSource);
  renderer.schedule({ exposure: 10 });
  const staleFrame = [...frames.values()][0];

  renderer.setSource(newSource);
  renderer.schedule({ exposure: -5 });
  runQueuedFramesInReverse(frames);
  staleFrame();

  assert.equal(draws.at(-1).source, newSource);
  assert.equal(draws.length, 1);
});

test('strength opacity is clamped to the compositor range', () => {
  const layer = { style: {} };
  const renderer = createPreviewRenderer({
    process: () => sampleResult,
    draw: () => {},
    requestFrame: () => 1,
    cancelFrame: () => {},
  });

  renderer.setStrength(layer, -10);
  assert.equal(layer.style.opacity, '0');
  renderer.setStrength(layer, 130);
  assert.equal(layer.style.opacity, '1');
});
