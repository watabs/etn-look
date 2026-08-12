export function createPreviewRenderer({ process, draw, requestFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame }) {
  let source = null;
  let frame = null;
  let generation = 0;
  let renderCount = 0;

  function invalidate() {
    generation += 1;
    if (frame !== null) cancelFrame(frame);
    frame = null;
  }

  function setSource(imageData) {
    invalidate();
    source = imageData;
  }

  function schedule(adjustments) {
    invalidate();
    const scheduledGeneration = generation;
    const scheduledSource = source;
    const scheduledAdjustments = { ...adjustments };
    frame = requestFrame(() => {
      if (!scheduledSource || scheduledGeneration !== generation) return;
      const processed = process(scheduledSource, { adjustments: scheduledAdjustments });
      renderCount += 1;
      if (scheduledGeneration !== generation) return;
      frame = null;
      draw(processed);
    });
  }

  function setStrength(layer, value) {
    const strength = Math.min(100, Math.max(0, Number(value)));
    layer.style.opacity = String(strength / 100);
  }

  return {
    setSource,
    schedule,
    invalidate,
    setStrength,
    getRenderCount: () => renderCount,
  };
}
