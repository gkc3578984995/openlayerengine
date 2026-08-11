import ImageState from 'ol/ImageState.js';
import type { Size } from 'ol/size.js';
import type { IconAnchorUnits, IconOrigin } from 'ol/style/Icon.js';
import ImageStyle from 'ol/style/Image.js';

export interface IsolatedCanvasIconOptions {
  readonly anchor?: readonly [number, number];
  readonly anchorOrigin?: IconOrigin;
  readonly anchorXUnits?: IconAnchorUnits;
  readonly anchorYUnits?: IconAnchorUnits;
  readonly displacement?: readonly [number, number];
  readonly opacity?: number;
  readonly offset?: readonly [number, number];
  readonly offsetOrigin?: IconOrigin;
  readonly rotateWithView?: boolean;
  readonly rotation?: number;
  readonly scale?: number | readonly [number, number];
  readonly size?: readonly [number, number];
}

/**
 * 直接持有打印 Session 的 Canvas，不创建 IconImage，也不写入 OpenLayers 全局图片缓存。
 * 它只服务已经加载完成的一次性渲染资源。
 */
export class IsolatedCanvasIcon extends ImageStyle {
  readonly #image: HTMLCanvasElement;
  readonly #anchor: readonly [number, number];
  readonly #anchorOrigin: IconOrigin;
  readonly #anchorXUnits: IconAnchorUnits;
  readonly #anchorYUnits: IconAnchorUnits;
  readonly #offset: readonly [number, number];
  readonly #offsetOrigin: IconOrigin;
  readonly #size: Size;

  constructor(image: HTMLCanvasElement, options: Readonly<IsolatedCanvasIconOptions> = {}) {
    super({
      opacity: options.opacity ?? 1,
      rotateWithView: options.rotateWithView ?? false,
      rotation: options.rotation ?? 0,
      scale: options.scale === undefined ? 1 : typeof options.scale === 'number' ? options.scale : [...options.scale],
      displacement: options.displacement === undefined ? [0, 0] : [...options.displacement],
      declutterMode: 'none'
    });
    this.#image = image;
    this.#anchor = options.anchor === undefined ? [0.5, 0.5] : [...options.anchor];
    this.#anchorOrigin = options.anchorOrigin ?? 'top-left';
    this.#anchorXUnits = options.anchorXUnits ?? 'fraction';
    this.#anchorYUnits = options.anchorYUnits ?? 'fraction';
    this.#offset = options.offset === undefined ? [0, 0] : [...options.offset];
    this.#offsetOrigin = options.offsetOrigin ?? 'top-left';
    this.#size = options.size === undefined ? [image.width, image.height] : [...options.size];
  }

  override clone(): IsolatedCanvasIcon {
    const scale = this.getScale();
    return new IsolatedCanvasIcon(this.#image, {
      anchor: this.#anchor,
      anchorOrigin: this.#anchorOrigin,
      anchorXUnits: this.#anchorXUnits,
      anchorYUnits: this.#anchorYUnits,
      displacement: this.getDisplacement() as [number, number],
      opacity: this.getOpacity(),
      offset: this.#offset,
      offsetOrigin: this.#offsetOrigin,
      rotateWithView: this.getRotateWithView(),
      rotation: this.getRotation(),
      scale: Array.isArray(scale) ? ([...scale] as [number, number]) : scale,
      size: this.#size as [number, number]
    });
  }

  override getAnchor(): number[] {
    const anchor: [number, number] = [this.#anchor[0], this.#anchor[1]];
    if (this.#anchorXUnits === 'fraction') anchor[0] *= this.#size[0];
    if (this.#anchorYUnits === 'fraction') anchor[1] *= this.#size[1];
    if (this.#anchorOrigin === 'top-right' || this.#anchorOrigin === 'bottom-right') anchor[0] = this.#size[0] - anchor[0];
    if (this.#anchorOrigin === 'bottom-left' || this.#anchorOrigin === 'bottom-right') anchor[1] = this.#size[1] - anchor[1];
    const displacement = this.getDisplacement();
    const scale = this.getScaleArray();
    return [anchor[0] - displacement[0] / scale[0], anchor[1] + displacement[1] / scale[1]];
  }

  override getImage(): HTMLCanvasElement {
    return this.#image;
  }

  override getHitDetectionImage(): HTMLCanvasElement {
    return this.#image;
  }

  override getImageState(): number {
    return ImageState.LOADED;
  }

  override getImageSize(): Size {
    return [this.#image.width, this.#image.height];
  }

  override getOrigin(): number[] {
    const origin: [number, number] = [this.#offset[0], this.#offset[1]];
    if (this.#offsetOrigin === 'top-right' || this.#offsetOrigin === 'bottom-right') {
      origin[0] = this.#image.width - this.#size[0] - origin[0];
    }
    if (this.#offsetOrigin === 'bottom-left' || this.#offsetOrigin === 'bottom-right') {
      origin[1] = this.#image.height - this.#size[1] - origin[1];
    }
    return origin;
  }

  override getSize(): Size {
    return [...this.#size];
  }

  override listenImageChange(): void {}

  override load(): void {}

  override unlistenImageChange(): void {}
}
