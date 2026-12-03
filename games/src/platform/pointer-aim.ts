/** Rail endpoints are fractions of the rendered canvas width, including camera perspective. */
export function bindPointerAim(
  canvas: HTMLCanvasElement,
  rail: readonly [number, number],
  setAim: (aim: number, event: PointerEvent) => void,
  signal: AbortSignal,
  surface: HTMLElement = canvas,
) {
  const options = { signal };
  function aim(event: PointerEvent) {
    const { left, width } = canvas.getBoundingClientRect();
    if (!width) return;
    const x = (event.clientX - left) / width;
    setAim(Math.max(0, Math.min(100, (100 * (x - rail[0])) / (rail[1] - rail[0]))), event);
  }
  function follow(event: PointerEvent) {
    if (event.isPrimary && (event.pointerType === "mouse" || surface.hasPointerCapture(event.pointerId))) {
      aim(event);
    }
  }
  surface.addEventListener("pointerenter", follow, options);
  surface.addEventListener("pointermove", follow, options);
  surface.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      if (event.pointerType !== "mouse") surface.setPointerCapture(event.pointerId);
      aim(event);
    },
    options,
  );
}
