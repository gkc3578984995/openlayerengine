import Feature from 'ol/Feature.js';
import Circle from 'ol/geom/Circle.js';
import Geometry from 'ol/geom/Geometry.js';
import LineString from 'ol/geom/LineString.js';
import Point from 'ol/geom/Point.js';
import Polygon from 'ol/geom/Polygon.js';
import { CapabilityError } from '../../core/errors.js';
import type { ShapePresentationFrame, ShapePresentationPort } from '../../core/ports/ShapePresentationPort.js';
import type { ShapeProjectionPort } from '../../core/ports/ShapeProjectionPort.js';
import type { ShapeRegistry } from '../../core/shape/ShapeRegistry.js';
import { renderTrustedShapeState } from '../../core/shape/trustedRender.js';
import type { PresentationGeometryState, RenderGeometryState, ShapeInput, ShapeState } from '../../core/shape/types.js';
import type { ElementStyleState } from '../../core/style/types.js';
import { PresentedGeometryCollection } from './PresentedGeometryCollection.js';
import { createPresentedPolygonGeometry, presentationLabel, PresentedPolygonGeometry, updatePresentationLabel } from './PresentedPolygonGeometry.js';

/** OpenLayers 接收的渲染几何类型。 */
export type RenderGeometryKind = RenderGeometryState['type'];

/** 在 Core 图形状态与 OpenLayers Geometry 之间建立单向投影。 */
export class GeometryCodec {
  readonly #shapes: ShapeRegistry;
  readonly #projection: ShapeProjectionPort;
  readonly #presentation: ShapePresentationPort | undefined;

  constructor(shapes: ShapeRegistry, projection: ShapeProjectionPort, presentation?: ShapePresentationPort) {
    this.#shapes = shapes;
    this.#projection = projection;
    this.#presentation = presentation;
  }

  /** 在 Store 写入前解析依赖当前 View 的 Shape 输入。 */
  materialize(input: ShapeInput | ShapeState, referenceState?: ShapeState): ShapeState {
    const definition = this.#shapes.get(input.type);
    if (definition.presentation?.materialize === undefined) return definition.normalize(input);
    if (this.#presentation === undefined) throw new CapabilityError(`Shape presentation adapter is unavailable: ${input.type}`);
    return this.#presentation.materialize(definition, input, referenceState);
  }

  /** 把规范状态投影到 Feature；几何类型未变时复用原对象。 */
  project(feature: Feature<Geometry>, state: ShapeState, style?: ElementStyleState): Geometry {
    const rendered = this.present(state, style);
    return projectRenderGeometry(feature, rendered);
  }

  /** 解析依赖当前 View 与 Style 的最终展示几何。 */
  present(state: ShapeState, style?: ElementStyleState): PresentationGeometryState {
    const definition = this.#shapes.get(state.type);
    if (definition.presentation === undefined) {
      return renderTrustedShapeState(definition, this.#projection.toViewState(state) as never);
    }
    if (this.#presentation === undefined) throw new CapabilityError(`Shape presentation adapter is unavailable: ${state.type}`);
    if (style === undefined) throw new CapabilityError(`Shape presentation requires an Element style: ${state.type}`);
    return this.#presentation.present(definition, this.#projection.toViewState(state), style).geometry;
  }

  /** 在冻结 View 帧中解析最终展示几何，不借用活动 Map 的 presentation。 */
  presentAt(state: ShapeState, style: ElementStyleState, frame: Readonly<ShapePresentationFrame>): PresentationGeometryState {
    const definition = this.#shapes.get(state.type);
    const viewState = this.#projection.toViewState(state);
    if (definition.presentation === undefined) return renderTrustedShapeState(definition, viewState as never);
    if (this.#presentation === undefined) throw new CapabilityError(`Shape presentation adapter is unavailable: ${state.type}`);
    return this.#presentation.presentAt(definition, viewState, style, frame).geometry;
  }

  /** 判断 Shape 是否需要在 View presentation revision 变化时重新投影。 */
  isViewDependent(state: ShapeState): boolean {
    return this.#shapes.get(state.type).presentation?.viewDependent === true;
  }

  /** 把规范 Shape 状态解析为当前 View 投影中的完整静态渲染几何。 */
  render(state: ShapeState): RenderGeometryState {
    const definition = this.#shapes.get(state.type);
    return renderTrustedShapeState(definition, this.#projection.toViewState(state) as never);
  }

  /** 规范化输入后返回其实际渲染类型。 */
  renderKind(input: ShapeInput): RenderGeometryKind {
    const definition = this.#shapes.get(input.type);
    const state = definition.normalize(input);
    return renderTrustedShapeState(definition, this.#projection.toViewState(state) as never).type;
  }
}

/** 把 RenderGeometry 投影到 Feature；规范绑定和动画替身共享同一实现。 */
export function projectRenderGeometry(feature: Feature<Geometry>, rendered: PresentationGeometryState, worldOffset = 0): Geometry {
  const current = feature.getGeometry();
  if (current !== undefined && updateOpenLayersGeometry(current, rendered, worldOffset)) return current;
  const geometry = createOpenLayersGeometry(rendered, worldOffset);
  feature.setGeometry(geometry);
  return geometry;
}

/** 把 presentation 纯数据创建为独立 OpenLayers Geometry。 */
export function createOpenLayersGeometry(rendered: PresentationGeometryState, worldOffset = 0): Geometry {
  assertWorldOffset(worldOffset);
  if (rendered.type === 'point') {
    return new Point(coordinatesWithWorldOffset(rendered.coordinates, worldOffset));
  }
  if (rendered.type === 'polyline') {
    return new LineString(sequenceWithWorldOffset(rendered.coordinates, worldOffset));
  }
  if (rendered.type === 'polygon') {
    return createPresentedPolygonGeometry(rendered, worldOffset);
  }
  if (rendered.type === 'circle') {
    return new Circle(coordinatesWithWorldOffset(rendered.center, worldOffset), rendered.radius);
  }
  const children = rendered.children.map((child) => createOpenLayersGeometry(child, worldOffset));
  return new PresentedGeometryCollection(children, rendered.label, worldOffset);
}

/** 确认 Geometry 可按公开 setter 原位接收同一 presentation 拓扑。 */
export function openLayersGeometrySupportsState(geometry: Geometry, rendered: PresentationGeometryState): boolean {
  if (rendered.type === 'point') return geometry instanceof Point;
  if (rendered.type === 'polyline') return geometry instanceof LineString;
  if (rendered.type === 'polygon') return geometry instanceof Polygon && (rendered.label === undefined || geometry instanceof PresentedPolygonGeometry);
  if (rendered.type === 'circle') return geometry instanceof Circle;
  if (!(geometry instanceof PresentedGeometryCollection)) return false;
  const children = geometry.getPresentationChildren();
  return children.length === rendered.children.length && children.every((child, index) => openLayersGeometrySupportsState(child, rendered.children[index]!));
}

/** 类型与拓扑未变时原位同步 Geometry；无法复用时返回 false，且不产生部分更新。 */
export function updateOpenLayersGeometry(geometry: Geometry, rendered: PresentationGeometryState, worldOffset = 0): boolean {
  assertWorldOffset(worldOffset);
  if (!openLayersGeometrySupportsState(geometry, rendered)) return false;
  if (rendered.type === 'point' && geometry instanceof Point) {
    geometry.setCoordinates(coordinatesWithWorldOffset(rendered.coordinates, worldOffset));
    return true;
  }
  if (rendered.type === 'polyline' && geometry instanceof LineString) {
    geometry.setCoordinates(sequenceWithWorldOffset(rendered.coordinates, worldOffset));
    return true;
  }
  if (rendered.type === 'polygon' && geometry instanceof Polygon) {
    geometry.setCoordinates(polygonWithWorldOffset(rendered.coordinates, worldOffset));
    updatePresentationLabel(geometry, rendered.label, worldOffset);
    return true;
  }
  if (rendered.type === 'circle' && geometry instanceof Circle) {
    geometry.setCenterAndRadius(coordinatesWithWorldOffset(rendered.center, worldOffset), rendered.radius);
    return true;
  }
  if (rendered.type === 'geometry-collection' && geometry instanceof PresentedGeometryCollection) {
    const children = geometry.getPresentationChildren();
    for (let index = 0; index < children.length; index += 1) {
      if (!updateOpenLayersGeometry(children[index]!, rendered.children[index]!, worldOffset)) return false;
    }
    updatePresentationLabel(geometry, rendered.label, worldOffset);
    return true;
  }
  return false;
}

/** 同拓扑 Geometry 之间复制坐标与显式文本定位，供伴随 Feature 保持对象身份。 */
export function copyOpenLayersGeometry(target: Geometry, source: Geometry): boolean {
  if (target instanceof Point && source instanceof Point) {
    target.setCoordinates(source.getCoordinates());
    return true;
  }
  if (target instanceof LineString && source instanceof LineString) {
    target.setCoordinates(source.getCoordinates());
    return true;
  }
  if (target instanceof Polygon && source instanceof Polygon) {
    if (presentationLabel(source) !== undefined && !(target instanceof PresentedPolygonGeometry)) return false;
    target.setCoordinates(source.getCoordinates());
    updatePresentationLabel(target, presentationLabel(source));
    return true;
  }
  if (target instanceof Circle && source instanceof Circle) {
    target.setCenterAndRadius(source.getCenter(), source.getRadius());
    return true;
  }
  if (target instanceof PresentedGeometryCollection && source instanceof PresentedGeometryCollection) {
    const targetChildren = target.getPresentationChildren();
    const sourceChildren = source.getPresentationChildren();
    if (targetChildren.length !== sourceChildren.length) return false;
    for (let index = 0; index < targetChildren.length; index += 1) {
      if (!openLayersGeometryKindsMatch(targetChildren[index]!, sourceChildren[index]!)) return false;
    }
    for (let index = 0; index < targetChildren.length; index += 1) {
      if (!copyOpenLayersGeometry(targetChildren[index]!, sourceChildren[index]!)) return false;
    }
    updatePresentationLabel(target, presentationLabel(source));
    return true;
  }
  return false;
}

type MutableCoordinates<T> = T extends readonly (infer Value)[] ? MutableCoordinates<Value>[] : T;

/** OL 的公开 Geometry API 只读取并扁平化输入；此处仅消除 readonly 类型差异，不共享其内部存储。 */
function asOpenLayersCoordinates<T extends readonly unknown[]>(coordinates: T): MutableCoordinates<T> {
  return coordinates as unknown as MutableCoordinates<T>;
}

function coordinatesWithWorldOffset<T extends readonly number[]>(coordinates: T, worldOffset: number): number[] {
  if (worldOffset === 0) return asOpenLayersCoordinates(coordinates);
  return coordinates.map((value, index) => (index === 0 ? value + worldOffset : value));
}

function sequenceWithWorldOffset(coordinates: readonly (readonly number[])[], worldOffset: number): number[][] {
  if (worldOffset === 0) return asOpenLayersCoordinates(coordinates);
  return coordinates.map((coordinate) => coordinatesWithWorldOffset(coordinate, worldOffset));
}

function polygonWithWorldOffset(coordinates: readonly (readonly (readonly number[])[])[], worldOffset: number): number[][][] {
  if (worldOffset === 0) return asOpenLayersCoordinates(coordinates);
  return coordinates.map((ring) => sequenceWithWorldOffset(ring, worldOffset));
}

function assertWorldOffset(worldOffset: number): void {
  if (!Number.isFinite(worldOffset)) throw new CapabilityError('Presentation world offset must be finite');
}

function openLayersGeometryKindsMatch(left: Geometry, right: Geometry): boolean {
  if (left instanceof Point && right instanceof Point) return true;
  if (left instanceof LineString && right instanceof LineString) return true;
  if (left instanceof Polygon && right instanceof Polygon) return presentationLabel(right) === undefined || left instanceof PresentedPolygonGeometry;
  if (left instanceof Circle && right instanceof Circle) return true;
  if (!(left instanceof PresentedGeometryCollection) || !(right instanceof PresentedGeometryCollection)) return false;
  const leftChildren = left.getPresentationChildren();
  const rightChildren = right.getPresentationChildren();
  return leftChildren.length === rightChildren.length && leftChildren.every((child, index) => openLayersGeometryKindsMatch(child, rightChildren[index]!));
}
