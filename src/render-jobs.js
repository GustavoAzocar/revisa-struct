export function createRenderSlot() {
  let current;

  function cancel() {
    const job = current;
    current = null;
    job?.task?.cancel();
  }

  return {
    cancel,
    start() {
      cancel();
      const job = {
        task: null,
        get active() {
          return current === job;
        },
        async wait(task, promise = task.promise) {
          job.task = task;
          try {
            await promise;
          } finally {
            job.task = null;
          }
        },
      };
      current = job;
      return job;
    },
  };
}

export function rasterScale(width, height, dpr) {
  const sideLimit = 3600;
  const pixelLimit = 8_000_000;
  // Leave room for rounding both canvas dimensions up to whole pixels.
  return Math.min(
    dpr,
    (sideLimit - 1) / Math.max(width, height),
    Math.sqrt((pixelLimit - 2 * sideLimit) / (width * height)),
  );
}

export function releaseCanvas(canvas) {
  if (canvas) canvas.width = canvas.height = 0;
}
