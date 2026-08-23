import Geometry from 'ol/geom/Geometry.js';
import GeometryCollection from 'ol/geom/GeometryCollection.js';
import { InvalidArgumentError } from '../../core/errors.js';
import type { RenderTextLabel } from '../../core/shape/types.js';
import { copyPresentationLabel, type PresentationLabelGeometry, presentationLabelsEqual, translatePresentationLabel } from './PresentedPolygonGeometry.js';

/**
 * 同时承载复合展示图元与显式文本定位的 GeometryCollection。
 *
 * child 引用只由 Adapter 内部读取并通过各自公开 setter 原位更新；Element 仍只绑定一个 Feature。
 */
export class PresentedGeometryCollection extends GeometryCollection implements PresentationLabelGeometry {
  #children: Geometry[];
  #childrenView: readonly Geometry[];
  #label: RenderTextLabel | undefined;

  constructor(children: readonly Geometry[], label?: RenderTextLabel, worldOffset = 0) {
    const stableChildren = copyChildren(children);
    super(stableChildren);
    this.#children = stableChildren;
    this.#childrenView = Object.freeze([...stableChildren]);
    this.#label = copyPresentationLabel(label, worldOffset);
  }

  /** 返回 Adapter 创建时保留的 child 引用，调用方不得替换或释放。 */
  getPresentationChildren(): readonly Geometry[] {
    return this.#childrenView;
  }

  /** 接受 OL 公共替换入口，并同步 Adapter 后续原位投影使用的真实 child 引用。 */
  override setGeometries(geometries: Geometry[]): void {
    super.setGeometries(copyChildren(geometries));
  }

  /** 兼容 OL 的数组替换入口，同时避免真实 children 与 Adapter 缓存分叉。 */
  override setGeometriesArray(geometries: Geometry[]): void {
    const stableChildren = copyChildren(geometries);
    this.#children = stableChildren;
    this.#childrenView = Object.freeze([...stableChildren]);
    super.setGeometriesArray(stableChildren);
  }

  /** 只暴露 child 数组浅拷贝；Geometry 实例仍保持 OL 的标准可变语义。 */
  override getGeometriesArray(): Geometry[] {
    return [...this.#children];
  }

  /** 返回不可变的当前帧文本定位快照。 */
  getPresentationLabel(): RenderTextLabel | undefined {
    return this.#label;
  }

  /** 更新显式文本定位；只有内容发生变化时才推进 Geometry revision。 */
  setPresentationLabel(label?: RenderTextLabel, worldOffset = 0): void {
    const next = copyPresentationLabel(label, worldOffset);
    if (presentationLabelsEqual(this.#label, next)) return;
    this.#label = next;
    this.changed();
  }

  /** world-wrap、Transform 和动画平移必须同步移动 child 与显式文本定位点。 */
  override translate(deltaX: number, deltaY: number): void {
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) throw new InvalidArgumentError('Presented GeometryCollection translation must be finite');
    if (this.#label !== undefined) this.#label = translatePresentationLabel(this.#label, deltaX, deltaY);
    super.translate(deltaX, deltaY);
  }

  override clone(): PresentedGeometryCollection {
    const clone = new PresentedGeometryCollection(
      this.#children.map((geometry) => geometry.clone()),
      this.#label
    );
    clone.applyProperties(this);
    return clone;
  }
}

function copyChildren(children: readonly Geometry[]): Geometry[] {
  if (!Array.isArray(children) || children.length === 0 || children.some((geometry) => !(geometry instanceof Geometry))) {
    throw new InvalidArgumentError('Presented GeometryCollection requires at least one OpenLayers Geometry child');
  }
  return [...children];
}
