import { BaseTexture, CanvasRenderer, Container, Sprite, Texture } from "pixi.js-legacy";

type Paint = (context: CanvasRenderingContext2D) => void;
type Surface = HTMLImageElement | HTMLCanvasElement;

/** A projected cabinet layer (metalwork, lighting or a tilted stack) in the Pixi display list. */
class CabinetLayer extends Container {
  constructor(private context: CanvasRenderingContext2D) {
    super();
  }
  paint: Paint;
  override _renderCanvas() {
    const context = this.context;
    const m = this.worldTransform;
    context.save();
    context.setTransform(m.a, m.b, m.c, m.d, m.tx, m.ty);
    try {
      this.paint(context);
    } finally {
      context.restore();
    }
  }
}

const scenes = new WeakMap<HTMLCanvasElement, CabinetScene>();
export class CabinetScene {
  private stage = new Container();
  private renderer: CanvasRenderer;
  private context: CanvasRenderingContext2D;
  private textures = new WeakMap<Surface, Texture>();
  private sprites: Sprite[] = [];
  private layers: CabinetLayer[] = [];
  private order: (Sprite | CabinetLayer)[] = [];
  private usedSprites = 0;
  private usedLayers = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.context = canvas.getContext("2d");
    this.stage.eventMode = "none";
    this.renderer = new CanvasRenderer({
      view: canvas,
      width: canvas.width,
      height: canvas.height,
      resolution: 1,
      backgroundAlpha: 0,
      eventMode: "none",
      antialias: true,
    });
  }

  begin(width: number, height: number, modelWidth: number, modelHeight: number) {
    if (this.renderer.width !== width || this.renderer.height !== height) this.renderer.resize(width, height);
    this.order.length = 0;
    this.stage.scale.set(width / modelWidth, height / modelHeight);
    this.usedSprites = this.usedLayers = 0;
  }

  sprite(image: Surface, x: number, y: number, width: number, height: number) {
    let texture = this.textures.get(image);
    if (!texture) {
      texture = new Texture(new BaseTexture(image));
      this.textures.set(image, texture);
    }
    const sprite = this.sprites[this.usedSprites++] ?? this.makeSprite();
    if (sprite.texture !== texture) sprite.texture = texture;
    sprite.position.set(x, y);
    sprite.width = width;
    sprite.height = height;
    this.order.push(sprite);
  }

  private makeSprite() {
    const sprite = new Sprite();
    this.sprites.push(sprite);
    return sprite;
  }

  layer(paint: Paint) {
    const layer = this.layers[this.usedLayers++] ?? new CabinetLayer(this.context);
    this.layers[this.usedLayers - 1] = layer;
    layer.paint = paint;
    this.order.push(layer);
  }

  render() {
    // Keep the common prefix attached. Most frames change transforms and textures only.
    const children = this.stage.children;
    let first = 0;
    while (first < this.order.length && children[first] === this.order[first]) first++;
    if (children.length > first) this.stage.removeChildren(first);
    for (let i = first; i < this.order.length; i++) this.stage.addChild(this.order[i]);
    this.renderer.render(this.stage);
    for (let i = this.usedLayers; i < this.layers.length && this.layers[i].paint; i++)
      this.layers[i].paint = undefined;
  }
  destroy() {
    this.stage.removeChildren();
    this.sprites.forEach((s) => s.destroy());
    this.layers.forEach((l) => l.destroy());
    this.stage.destroy();
    this.renderer.destroy(false);
  }
}

export function frameScene(canvas: HTMLCanvasElement, width: number, height: number) {
  let scene = scenes.get(canvas);
  if (!scene) {
    scene = new CabinetScene(canvas);
    scenes.set(canvas, scene);
  }
  scene.begin(canvas.width, canvas.height, width, height);
  return scene;
}
export function releaseScene(canvas: HTMLCanvasElement) {
  scenes.get(canvas)?.destroy();
  scenes.delete(canvas);
}
