interface Elements {
  skyline: HTMLCanvasElement;
  "brand-mascot": HTMLCanvasElement;
  "photo-badge": HTMLElementTagNameMap["img"];
  sound: HTMLElementTagNameMap["button"];
  help: HTMLElementTagNameMap["button"];
  "panorama-plate": HTMLElementTagNameMap["img"];
  "photo-plate": HTMLElementTagNameMap["img"];
  "photo-spout": HTMLElementTagNameMap["img"];
  "photo-grip": HTMLElementTagNameMap["img"];
  "pixel-plate": HTMLCanvasElement;
  "brass-token": HTMLElementTagNameMap["img"];
  "mascot-clear-atlas": HTMLElementTagNameMap["img"];
  "mascot-pixel-atlas": HTMLElementTagNameMap["img"];
  "marquee-mascot": HTMLCanvasElement;
  field: HTMLCanvasElement;
  "cab-drop": HTMLElementTagNameMap["button"];
  "photo-button": HTMLElementTagNameMap["img"];
  "cab-aim": HTMLElementTagNameMap["input"];
  "overhead-lights": SVGElementTagNameMap["svg"];
  "score-mounts": SVGElementTagNameMap["svg"];
  "back-home": HTMLElementTagNameMap["button"];
  "aim-left": HTMLElementTagNameMap["button"];
  aim: HTMLElementTagNameMap["input"];
  "aim-right": HTMLElementTagNameMap["button"];
  drop: HTMLElementTagNameMap["button"];
  rules: HTMLElementTagNameMap["dialog"];
  "close-help": HTMLElementTagNameMap["button"];
  play: HTMLElementTagNameMap["button"];
  "station-sign": HTMLElementTagNameMap["div"];
}
export function element<K extends keyof Elements>(id: K): Elements[K];
export function element(id: string): HTMLElement;
export function element(id: string): Element {
  const node = document.getElementById(id);
  if (!node) throw new Error("Missing cabinet element: " + id);
  return node;
}
