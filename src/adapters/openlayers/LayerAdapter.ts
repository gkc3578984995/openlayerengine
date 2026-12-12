import type Feature from 'ol/Feature.js';
import type OlMap from 'ol/Map.js';
import Collection from 'ol/Collection.js';
import type Geometry from 'ol/geom/Geometry.js';
import BaseLayer from 'ol/layer/Base.js';
import LayerGroup from 'ol/layer/Group.js';
import TileLayer from 'ol/layer/Tile.js';
import VectorLayer from 'ol/layer/Vector.js';
import ImageTileSource, { type UrlGetter } from 'ol/source/ImageTile.js';
import OSM from 'ol/source/OSM.js';
import TileSource from 'ol/source/Tile.js';
import TileWMS from 'ol/source/TileWMS.js';
import VectorSource from 'ol/source/Vector.js';
import { InvalidArgumentError, ObjectDisposedError } from '../../core/errors.js';
import type { CoreLayerSpec, CoreLayerState, LayerOwnership, LayerPresentation, TileSourcePresetState, XyzTileBand } from '../../core/layer/types.js';
import { isNativeRef } from '../../core/native/types.js';
import { defaultErrorReporter, type ErrorReporter } from '../../core/ports/ErrorReporter.js';
import type { LayerPort } from '../../core/ports/LayerPort.js';
import { markInternalTransientLayer } from './internalLayerRole.js';
import type { NativeRefRegistry } from './NativeRefRegistry.js';

type VectorFeatureSource = VectorSource<Feature<Geometry>>;
type PublicTileUrlFunction = (coordinate: [z: number, x: number, y: number]) => string;

/** 图层适配器的可选配置。 */
export interface LayerAdapterOptions {
  /** 接收资源清理与监听器中的非致命错误。 */
  readonly errorReporter?: ErrorReporter;
}

/** 单个已挂载图层及其资源所有权信息。 */
interface AdapterRecord {
  readonly id: string;
  readonly kind: CoreLayerState['kind'];
  readonly layer: BaseLayer;
  readonly layerOwned: boolean;
  readonly adapterCreatedLayer: boolean;
  readonly releaseBands?: () => void;
  resourceOwnershipActive: boolean;
  readonly source?: TileSource | VectorFeatureSource;
  readonly sourceMode?: 'exclusive' | 'shared';
  readonly sourceOwnership?: LayerOwnership;
  readonly vectorSource?: VectorFeatureSource;
  readonly declutter?: boolean;
  readonly presentation: LayerPresentation;
}

/** 仅承载 view-dependent Shape 显式文字的伴随图层。 */
interface PresentationLabelRecord {
  readonly layerId: string;
  readonly layer: VectorLayer;
  readonly source: VectorFeatureSource;
}

/** 共享瓦片 Source 的引用计数和所有权状态。 */
interface SharedSourceRecord {
  readonly ownership: LayerOwnership;
  count: number;
  ownershipTransferred: boolean;
}

/** 将 Core 图层配置映射为 OpenLayers 图层，并执行明确的资源所有权规则。 */
export class LayerAdapter implements LayerPort {
  readonly #map: OlMap;
  readonly #rootLayers: Collection<BaseLayer>;
  readonly #nativeRefs: NativeRefRegistry;
  readonly #errorReporter: ErrorReporter;
  readonly #records = new Map<string, AdapterRecord>();
  readonly #layerIds = new WeakMap<BaseLayer, string>();
  readonly #vectorLayerIds = new WeakMap<BaseLayer, string>();
  readonly #presentationLabels = new Map<string, PresentationLabelRecord>();
  readonly #sharedSources = new Map<TileSource, SharedSourceRecord>();
  #presentationLabelsSuspended = false;
  #disposed = false;

  constructor(map: OlMap, nativeRefs: NativeRefRegistry, options: LayerAdapterOptions = {}) {
    this.#map = map;
    this.#rootLayers = map.getLayers();
    this.#nativeRefs = nativeRefs;
    this.#errorReporter = options.errorReporter ?? defaultErrorReporter;
  }

  /** 准备并挂载图层；监听器抛错时以地图集合中的实际状态为准。 */
  attach(spec: Readonly<CoreLayerSpec>): LayerPresentation {
    this.#assertActive();
    if (this.#records.has(spec.id)) throw new InvalidArgumentError(`Layer adapter id already exists: ${spec.id}`);

    const prepared = this.#prepare(spec);
    let inserted = false;
    try {
      this.#rootLayers.push(prepared.layer);
      inserted = this.#rootLayers.getArray().includes(prepared.layer);
    } catch (error) {
      inserted = this.#rootLayers.getArray().includes(prepared.layer);
      if (!inserted) {
        this.#rollbackPrepared(prepared);
        throw error;
      }
      this.#report(error, 'attach-listener');
    }
    if (!inserted) {
      this.#rollbackPrepared(prepared);
      throw new InvalidArgumentError(`OpenLayers did not attach layer: ${spec.id}`);
    }

    this.#records.set(spec.id, prepared);
    this.#layerIds.set(prepared.layer, spec.id);
    if (prepared.vectorSource !== undefined) this.#vectorLayerIds.set(prepared.layer, spec.id);
    if (prepared.sourceMode === 'shared' && prepared.source instanceof TileSource && prepared.sourceOwnership !== undefined) {
      const shared = this.#sharedSources.get(prepared.source);
      if (shared === undefined) {
        this.#sharedSources.set(prepared.source, {
          ownership: prepared.sourceOwnership,
          count: 1,
          ownershipTransferred: prepared.sourceOwnership === 'earth' && prepared.resourceOwnershipActive
        });
      } else {
        shared.count += 1;
        if (prepared.sourceOwnership === 'earth' && prepared.resourceOwnershipActive) shared.ownershipTransferred = true;
      }
    }
    return prepared.presentation;
  }

  /** 确认外部原生资源已完成所有权交接。 */
  completeResourceHandoff(id: string): void {
    const record = this.#records.get(id);
    if (record === undefined || record.resourceOwnershipActive) return;
    record.resourceOwnershipActive = true;
    if (record.sourceMode === 'shared' && record.source instanceof TileSource && record.sourceOwnership === 'earth') {
      const shared = this.#sharedSources.get(record.source);
      if (shared !== undefined) shared.ownershipTransferred = true;
    }
  }

  /** 只同步可见性、不透明度和层级，不改变图层身份。 */
  update(before: Readonly<CoreLayerState>, after: Readonly<CoreLayerState>): void {
    this.#assertActive();
    if (before.id !== after.id || before.kind !== after.kind) throw new InvalidArgumentError('Layer adapter update cannot change id or kind');
    const record = this.#records.get(before.id);
    if (record === undefined) throw new InvalidArgumentError(`Layer adapter record does not exist: ${before.id}`);
    this.#applyPresentation(record.layer, after);
    const presentationLabel = this.#presentationLabels.get(before.id);
    if (presentationLabel !== undefined) this.#syncPresentationLabel(record, presentationLabel);
  }

  /** 从地图移除图层，并按独占、共享及所有权规则清理资源。 */
  detach(id: string): void {
    this.#assertActive();
    const record = this.#records.get(id);
    if (record === undefined) throw new InvalidArgumentError(`Layer adapter record does not exist: ${id}`);
    this.#records.delete(id);
    this.#layerIds.delete(record.layer);
    this.#vectorLayerIds.delete(record.layer);

    const presentationLabel = this.#presentationLabels.get(id);
    if (presentationLabel !== undefined) {
      this.#presentationLabels.delete(id);
      this.#detachPresentationLabel(presentationLabel);
    }

    try {
      this.#rootLayers.remove(record.layer);
    } catch (error) {
      this.#report(error, 'detach-listener');
      if (this.#rootLayers.getArray().includes(record.layer)) {
        try {
          this.#rootLayers.remove(record.layer);
        } catch (retryError) {
          this.#report(retryError, 'detach-listener-retry');
        }
      }
    }

    if (record.vectorSource !== undefined) this.#attempt(() => record.vectorSource?.clear(true), 'clear-vector-source');
    record.releaseBands?.();
    if (record.layerOwned && (record.adapterCreatedLayer || record.resourceOwnershipActive)) this.#attempt(() => record.layer.dispose(), 'dispose-layer');
    this.#releaseSource(record);
  }

  /** 取得当前已挂载的 OpenLayers 图层。 */
  requireLayer(id: string): BaseLayer {
    this.#assertActive();
    const layer = this.#records.get(id)?.layer;
    if (layer === undefined) throw new ObjectDisposedError(`Layer is not attached: ${id}`);
    return layer;
  }

  /** 取得已注册矢量图层的 Source。 */
  requireVectorSource(id: string): VectorFeatureSource {
    this.#assertActive();
    const source = this.#records.get(id)?.vectorSource;
    if (source === undefined) throw new InvalidArgumentError(`Registered layer is not vector: ${id}`);
    return source;
  }

  /** 延迟创建与业务矢量层相邻的显式文字层，并返回其 Source。 */
  ensurePresentationLabelSource(id: string): VectorFeatureSource {
    this.#assertActive();
    const existing = this.#presentationLabels.get(id);
    if (existing !== undefined) return existing.source;
    const owner = this.#records.get(id);
    if (owner?.vectorSource === undefined || !(owner.layer instanceof VectorLayer)) {
      throw new InvalidArgumentError(`Registered layer is not vector: ${id}`);
    }

    const source = new VectorSource<Feature<Geometry>>({ wrapX: owner.vectorSource.getWrapX() });
    let layer: VectorLayer | undefined;
    try {
      layer = markInternalTransientLayer(
        new VectorLayer({
          source,
          style: null,
          ...(owner.declutter === undefined ? {} : { declutter: owner.declutter }),
          visible: false,
          opacity: owner.layer.getOpacity(),
          ...(owner.layer.getZIndex() === undefined ? {} : { zIndex: owner.layer.getZIndex() })
        })
      );
      const ownerIndex = this.#rootLayers.getArray().indexOf(owner.layer);
      if (ownerIndex < 0) throw new ObjectDisposedError(`Layer is not attached: ${id}`);
      let inserted = false;
      try {
        this.#rootLayers.insertAt(ownerIndex + 1, layer);
        inserted = this.#rootLayers.getArray().includes(layer);
      } catch (error) {
        inserted = this.#rootLayers.getArray().includes(layer);
        if (!inserted) throw error;
        this.#report(error, 'attach-presentation-label-listener');
      }
      if (!inserted) throw new InvalidArgumentError(`OpenLayers did not attach presentation label layer: ${id}`);
      const record: PresentationLabelRecord = { layerId: id, layer, source };
      this.#presentationLabels.set(id, record);
      this.#syncPresentationLabel(owner, record);
      return source;
    } catch (error) {
      if (layer !== undefined && this.#rootLayers.getArray().includes(layer)) {
        try {
          this.#rootLayers.remove(layer);
        } catch (removeError) {
          this.#report(removeError, 'rollback-presentation-label-listener');
        }
      }
      if (layer !== undefined) this.#disposeRollback(layer);
      this.#disposeRollback(source);
      throw error;
    }
  }

  /** 返回已经创建的显式文字层；不会因读取而分配资源。 */
  presentationLabelLayer(id: string): VectorLayer | undefined {
    this.#assertActive();
    return this.#presentationLabels.get(id)?.layer;
  }

  /** 返回当前全部显式文字 Source 的不可变快照。 */
  presentationLabelSources(): readonly VectorFeatureSource[] {
    this.#assertActive();
    return Object.freeze([...this.#presentationLabels.values()].map(({ source }) => source));
  }

  /** View 连续缩放或旋转时只暂停显式文字层。 */
  setPresentationLabelsSuspended(suspended: boolean): void {
    this.#assertActive();
    if (this.#presentationLabelsSuspended === suspended) return;
    this.#presentationLabelsSuspended = suspended;
    for (const record of this.#presentationLabels.values()) {
      const owner = this.#records.get(record.layerId);
      if (owner !== undefined) this.#syncPresentationLabel(owner, record);
    }
    const render = this.#map.render;
    if (typeof render === 'function') render.call(this.#map);
  }

  /** 供动画合成路径复用同一显式文字运动门控。 */
  presentationLabelsSuspended(): boolean {
    this.#assertActive();
    return this.#presentationLabelsSuspended;
  }

  layerIdFor(layer: BaseLayer): string | undefined {
    this.#assertActive();
    return this.#layerIds.get(layer);
  }

  vectorLayerIdFor(layer: BaseLayer): string | undefined {
    this.#assertActive();
    return this.#vectorLayerIds.get(layer);
  }

  isRegisteredVectorLayer(layer: BaseLayer): boolean {
    this.#assertActive();
    return this.#vectorLayerIds.has(layer);
  }

  /** 返回当前所有矢量 Source 的不可变快照。 */
  vectorSources(): readonly VectorFeatureSource[] {
    this.#assertActive();
    return Object.freeze([...this.#records.values()].flatMap(({ vectorSource }) => (vectorSource === undefined ? [] : [vectorSource])));
  }

  /** 按各自所有权规则移除全部图层。 */
  destroy(): void {
    if (this.#disposed) return;
    for (const id of [...this.#records.keys()]) this.detach(id);
    this.#disposed = true;
  }

  /** 根据 Core 配置准备一个尚未挂载的图层记录。 */
  #prepare(spec: Readonly<CoreLayerSpec>): AdapterRecord {
    if (spec.kind === 'vector') {
      const source = new VectorSource<Feature<Geometry>>({ wrapX: spec.wrapX });
      try {
        const layer = new VectorLayer({
          source,
          declutter: spec.declutter,
          style: null,
          visible: spec.visible,
          opacity: spec.opacity,
          ...(spec.zIndex === undefined ? {} : { zIndex: spec.zIndex })
        });
        return {
          id: spec.id,
          kind: spec.kind,
          layer,
          layerOwned: true,
          adapterCreatedLayer: true,
          resourceOwnershipActive: true,
          source,
          sourceMode: 'exclusive',
          sourceOwnership: 'earth',
          vectorSource: source,
          declutter: spec.declutter,
          presentation: presentationOf(layer)
        };
      } catch (error) {
        this.#disposeRollback(source);
        throw error;
      }
    }

    if (spec.kind === 'tile') {
      const tileSource = spec.source;
      const preset = !isNativeRef(tileSource);
      if (preset && 'bands' in tileSource) return this.#prepareBands(spec, tileSource.bands);
      const resourceOwnershipActive = preset || !this.#nativeRefs.isProvisional('source', tileSource);
      const source = preset ? createPresetSource(tileSource) : this.#nativeRefs.require<TileSource>('source', tileSource);
      if (!(source instanceof TileSource)) {
        if (preset) this.#disposeRollback(source);
        throw new InvalidArgumentError('Custom tile source reference must resolve to an OpenLayers TileSource');
      }
      if (!preset) this.#assertSourceOwnership(source, spec.sourceOwnership);
      try {
        const layer = new TileLayer({
          source,
          minZoom: spec.minZoom,
          maxZoom: spec.maxZoom,
          visible: spec.visible,
          opacity: spec.opacity,
          ...(spec.zIndex === undefined ? {} : { zIndex: spec.zIndex })
        });
        return {
          id: spec.id,
          kind: spec.kind,
          layer,
          layerOwned: true,
          adapterCreatedLayer: true,
          resourceOwnershipActive,
          source,
          sourceMode: preset ? 'exclusive' : 'shared',
          sourceOwnership: spec.sourceOwnership,
          presentation: presentationOf(layer)
        };
      } catch (error) {
        if (preset) this.#disposeRollback(source);
        throw error;
      }
    }

    const layer = this.#nativeRefs.require<BaseLayer>('layer', spec.ref);
    if (!(layer instanceof BaseLayer)) throw new InvalidArgumentError('Native layer reference must resolve to an OpenLayers BaseLayer');
    if (this.#layerIds.has(layer) || containsManagedLayer(this.#map, layer)) throw new InvalidArgumentError('Native layer is already attached to this map');
    return {
      id: spec.id,
      kind: spec.kind,
      layer,
      layerOwned: spec.ownership === 'earth',
      adapterCreatedLayer: false,
      resourceOwnershipActive: !this.#nativeRefs.isProvisional('layer', spec.ref),
      presentation: presentationOf(layer)
    };
  }

  /** 确认共享 Source 没有混用不同所有权。 */
  #assertSourceOwnership(source: TileSource, ownership: LayerOwnership): void {
    const existing = this.#sharedSources.get(source);
    if (existing !== undefined && existing.ownership !== ownership) {
      throw new InvalidArgumentError('A custom tile source cannot mix external and earth ownership');
    }
  }

  #prepareBands(spec: Extract<CoreLayerSpec, { kind: 'tile' }>, bands: readonly XyzTileBand[]): AdapterRecord {
    const sources: TileSource[] = [];
    const children: TileLayer[] = [];
    const releaseChildren = () => {
      for (const layer of children) this.#attempt(() => layer.dispose(), 'dispose-band-layer');
      for (const source of sources) this.#attempt(() => source.dispose(), 'dispose-band-source');
    };
    try {
      for (const band of bands) {
        const { url, attributions } = band;
        const source = createPresetSource({ preset: 'xyz', url, ...(attributions === undefined ? {} : { attributions }) });
        sources.push(source);
        children.push(new TileLayer({ source, minZoom: band.minZoom, maxZoom: band.maxZoom }));
      }
      const layer = new LayerGroup({
        layers: children,
        visible: spec.visible,
        opacity: spec.opacity,
        zIndex: spec.zIndex,
        minZoom: spec.minZoom,
        maxZoom: spec.maxZoom
      });
      return {
        id: spec.id,
        kind: 'tile',
        layer,
        layerOwned: true,
        adapterCreatedLayer: true,
        resourceOwnershipActive: true,
        presentation: presentationOf(layer),
        releaseBands: () => {
          // LayerGroup 监听当前集合及子层；替换集合会解除这些监听，并保留调用方自行加入的资源。
          const empty = new Collection<BaseLayer>();
          const attached = layer.getLayers();
          this.#attempt(() => layer.setLayers(empty), 'detach-band-layers');
          if (layer.getLayers() === attached) {
            // 集合逐项移除时，OL 先注销子层监听，再通知外部的 removelayer 监听器。
            for (const child of attached.getArray().slice()) this.#attempt(() => attached.remove(child), 'detach-band-layer');
          }
          releaseChildren();
        }
      };
    } catch (error) {
      releaseChildren();
      throw error;
    }
  }

  /** 将可见性、不透明度和层级应用到图层。 */
  #applyPresentation(layer: BaseLayer, state: Readonly<CoreLayerState>): void {
    this.#setAndRecover(layer, 'visible', state.visible, () => layer.setVisible(state.visible));
    this.#setAndRecover(layer, 'opacity', state.opacity, () => layer.setOpacity(state.opacity));
    if (state.zIndex === undefined) {
      try {
        layer.unset('zIndex');
      } catch (error) {
        this.#report(error, 'update-z-index');
        this.#attempt(() => layer.unset('zIndex', true), 'recover-z-index');
      }
    } else {
      const zIndex = state.zIndex;
      this.#setAndRecover(layer, 'zIndex', zIndex, () => layer.setZIndex(zIndex));
    }
  }

  /** 伴随文字层继承业务层展示属性；运动期的隐藏只作用于伴随层。 */
  #syncPresentationLabel(owner: AdapterRecord, label: PresentationLabelRecord): void {
    const layer = label.layer;
    const visible = !this.#presentationLabelsSuspended && owner.layer.getVisible();
    this.#setAndRecover(layer, 'visible', visible, () => layer.setVisible(visible));
    const opacity = owner.layer.getOpacity();
    this.#setAndRecover(layer, 'opacity', opacity, () => layer.setOpacity(opacity));
    const zIndex = owner.layer.getZIndex();
    if (zIndex === undefined) {
      try {
        layer.unset('zIndex');
      } catch (error) {
        this.#report(error, 'update-presentation-label-z-index');
        this.#attempt(() => layer.unset('zIndex', true), 'recover-presentation-label-z-index');
      }
    } else {
      this.#setAndRecover(layer, 'zIndex', zIndex, () => layer.setZIndex(zIndex));
    }
  }

  /** 移除并释放 adapter 自建的显式文字层。 */
  #detachPresentationLabel(record: PresentationLabelRecord): void {
    try {
      this.#rootLayers.remove(record.layer);
    } catch (error) {
      this.#report(error, 'detach-presentation-label-listener');
      if (this.#rootLayers.getArray().includes(record.layer)) {
        this.#attempt(() => this.#rootLayers.remove(record.layer), 'detach-presentation-label-listener-retry');
      }
    }
    this.#attempt(() => record.source.clear(true), 'clear-presentation-label-source');
    this.#attempt(() => record.layer.dispose(), 'dispose-presentation-label-layer');
    this.#attempt(() => record.source.dispose(), 'dispose-presentation-label-source');
  }

  /** 执行标准 setter，失败时用静默属性写入恢复状态。 */
  #setAndRecover(layer: BaseLayer, key: string, value: unknown, setter: () => void): void {
    try {
      setter();
    } catch (error) {
      this.#report(error, `update-${key}`);
      this.#attempt(() => layer.set(key, value, true), `recover-${key}`);
    }
  }

  /** 按独占、共享和所有权规则释放 Source。 */
  #releaseSource(record: AdapterRecord): void {
    const source = record.source;
    if (source === undefined) return;
    if (record.sourceMode === 'exclusive') {
      this.#attempt(() => source.dispose(), 'dispose-source');
      return;
    }
    if (!(source instanceof TileSource) || record.sourceOwnership === undefined) return;
    const shared = this.#sharedSources.get(source);
    if (shared === undefined) return;
    shared.count -= 1;
    if (shared.count > 0) return;
    this.#sharedSources.delete(source);
    if (shared.ownership === 'earth' && shared.ownershipTransferred) this.#attempt(() => source.dispose(), 'dispose-source');
  }

  /** 回滚尚未挂载成功的图层和独占 Source。 */
  #rollbackPrepared(record: AdapterRecord): void {
    record.releaseBands?.();
    if (record.adapterCreatedLayer) this.#disposeRollback(record.layer);
    if (record.sourceMode === 'exclusive' && record.source !== undefined) this.#disposeRollback(record.source);
  }

  /** 尽力销毁回滚过程中的临时资源。 */
  #disposeRollback(value: { dispose(): void }): void {
    try {
      value.dispose();
    } catch (error) {
      this.#report(error, 'rollback-dispose');
    }
  }

  /** 执行清理操作，并把错误交给上报器。 */
  #attempt(work: () => void, operation: string): void {
    try {
      work();
    } catch (error) {
      this.#report(error, operation);
    }
  }

  /** 安全上报适配器内部错误。 */
  #report(error: unknown, operation: string): void {
    try {
      const result = (this.#errorReporter as (reportedError: unknown, context: object) => unknown)(error, { source: 'LayerAdapter', operation });
      void Promise.resolve(result).catch(() => undefined);
    } catch {
      // 错误上报失败不能破坏已经请求的图层状态。
    }
  }

  /** 确认适配器仍可使用。 */
  #assertActive(): void {
    if (this.#disposed) throw new ObjectDisposedError('LayerAdapter has been destroyed');
  }
}

/** 生成紧凑目录格式的瓦片地址。 */
export function compactTileUrl(baseUrl: string, z: number, x: number, y: number): string {
  const base = requireNonEmptyUrl(baseUrl).replace(/\/+$/u, '');
  if (base.length === 0) throw new InvalidArgumentError('Compact tile base URL must not contain only slashes');
  for (const [label, value] of [
    ['z', z],
    ['x', x],
    ['y', y]
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0) throw new InvalidArgumentError(`Compact tile ${label} must be a non-negative safe integer`);
  }
  return `${base}/L${z.toString(10).padStart(2, '0')}/R${y.toString(16).toUpperCase().padStart(8, '0')}/C${x.toString(16).toUpperCase().padStart(8, '0')}.jpg`;
}

/** 将公开瓦片回调包装为 OpenLayers URL 获取函数。 */
export function wrapTileUrlFunction(callback: PublicTileUrlFunction): UrlGetter {
  if (typeof callback !== 'function') throw new InvalidArgumentError('tileUrlFunction must be a function');
  return (z, x, y) => {
    const result = callback([z, x, y]);
    if (typeof result !== 'string' || result.trim().length === 0) throw new InvalidArgumentError('tileUrlFunction must return a non-empty string');
    return result;
  };
}

/** 使用公开瓦片回调创建 ImageTileSource。 */
export function createCallbackImageTileSource(callback: PublicTileUrlFunction, attributions?: string | readonly string[]): ImageTileSource {
  return new ImageTileSource({
    url: wrapTileUrlFunction(callback),
    ...(attributions === undefined ? {} : { attributions: typeof attributions === 'string' ? attributions : [...attributions] })
  });
}

/** 根据内置瓦片配置创建 Source。 */
function createPresetSource(source: Exclude<TileSourcePresetState, { bands: unknown }>): TileSource {
  if (source.preset === 'osm') return new OSM();
  if (source.preset === 'tile-wms') {
    return new TileWMS({
      url: source.url,
      crossOrigin: 'anonymous',
      params: { ...source.params },
      serverType: source.serverType,
      attributions: typeof source.attributions === 'string' ? source.attributions : source.attributions?.slice()
    });
  }
  if (source.preset === 'xyz') {
    return new ImageTileSource({
      url: source.url,
      ...(source.attributions === undefined ? {} : { attributions: typeof source.attributions === 'string' ? source.attributions : [...source.attributions] })
    });
  }
  return new ImageTileSource({ url: (z, x, y) => compactTileUrl(source.baseUrl, z, x, y) });
}

/** 读取并校验 OpenLayers 图层的展示状态。 */
function presentationOf(layer: BaseLayer): LayerPresentation {
  const visible = layer.getVisible();
  const opacity = layer.getOpacity();
  const zIndex = layer.getZIndex();
  if (typeof visible !== 'boolean') throw new InvalidArgumentError('Native layer visible must be boolean');
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new InvalidArgumentError('Native layer opacity must be between 0 and 1');
  if (zIndex !== undefined && !Number.isFinite(zIndex)) throw new InvalidArgumentError('Native layer zIndex must be finite');
  return Object.freeze({ visible, opacity, ...(zIndex === undefined ? {} : { zIndex }) });
}

/** 递归判断地图中是否已经包含目标图层。 */
function containsManagedLayer(map: OlMap, target: BaseLayer): boolean {
  const visit = (layers: readonly BaseLayer[]): boolean =>
    layers.some((layer) => layer === target || (layer instanceof LayerGroup && visit(layer.getLayers().getArray())));
  return visit(map.getLayers().getArray()) || map.getAllLayers().some((layer) => layer === target);
}

/** 读取不能为空的瓦片地址。 */
function requireNonEmptyUrl(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new InvalidArgumentError('Tile URL must be a non-empty string');
  return value;
}
