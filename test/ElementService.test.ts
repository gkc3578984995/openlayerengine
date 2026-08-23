import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Polygon from 'ol/geom/Polygon.js';
import Style from 'ol/style/Style.js';
import { describe, expect, it, vi } from 'vitest';
import { identityShapeProjection } from './helpers/shapeProjection.js';
import { createTestShapePresentation, testShapePresentation } from './helpers/shapePresentation.js';
import { FeatureBinding } from '../src/adapters/openlayers/FeatureBinding.js';
import { GeometryCodec } from '../src/adapters/openlayers/GeometryCodec.js';
import { LayerAdapter } from '../src/adapters/openlayers/LayerAdapter.js';
import { NativeRefRegistry } from '../src/adapters/openlayers/NativeRefRegistry.js';
import { StyleCompiler } from '../src/adapters/openlayers/style/StyleCompiler.js';
import { basicShapeDefinitions } from '../src/builtins/shapes/basic.js';
import { plotShapeDefinitions } from '../src/builtins/shapes/plot/index.js';
import { ElementStore } from '../src/core/element/ElementStore.js';
import { InvalidArgumentError, InvalidSelectorError, ObjectDisposedError } from '../src/core/errors.js';
import { LayerManager } from '../src/core/layer/LayerManager.js';
import type { HitTestPort } from '../src/core/ports/HitTestPort.js';
import type { ElementProtectionViewPort } from '../src/core/ports/ElementProtectionPort.js';
import type { ShapeProjectionPort } from '../src/core/ports/ShapeProjectionPort.js';
import type { ShapePresentationPort } from '../src/core/ports/ShapePresentationPort.js';
import { ShapeRegistry } from '../src/core/shape/ShapeRegistry.js';
import { isNativeStyleRef } from '../src/core/style/types.js';
import { Element } from '../src/facade/Element.js';
import { ElementServiceImpl } from '../src/facade/ElementService.js';
import { LayerServiceImpl } from '../src/facade/LayerService.js';
import type { ElementHit } from '../src/facade/types.js';
import { ElementProtectionService } from '../src/services/protection/ElementProtectionService.js';
import { assertStructuredStyleSpec } from '../src/services/style/StyleService.js';
import { coversCapabilities } from './fixtures/capabilityCoverage.js';
import { createTestMap } from './fixtures/Task8Map.js';

class FakeHitTest implements HitTestPort {
  hit: { readonly elementId: string; readonly layerId: string } | undefined;
  extent: readonly [number, number, number, number] | undefined;
  atPixel(): { readonly elementId: string; readonly layerId: string } | undefined {
    return this.hit;
  }
  getScreenExtent(): readonly [number, number, number, number] | undefined {
    return this.extent;
  }
}

function setup(
  createIds: string[] = [],
  shapeProjection: ShapeProjectionPort = identityShapeProjection,
  shapePresentation: ShapePresentationPort = testShapePresentation
) {
  const refs = new NativeRefRegistry();
  const shapes = new ShapeRegistry([...basicShapeDefinitions, ...plotShapeDefinitions]);
  let nextId = 0;
  const createId = () => createIds[nextId++] ?? `generated-${nextId}`;
  const store = new ElementStore(shapes, {
    createId,
    validateElement(state) {
      manager.requireVector(state.layerId);
      if (isNativeStyleRef(state.style)) void refs.requireStyle(state.style);
      else assertStructuredStyleSpec(state.style);
    }
  });
  const adapter = new LayerAdapter(createTestMap(), refs);
  const manager = new LayerManager(store, adapter);
  const layers = new LayerServiceImpl(manager, adapter, refs);
  const geometry = new GeometryCodec(shapes, shapeProjection, shapePresentation);
  const binding = new FeatureBinding(store, adapter, geometry, new StyleCompiler(refs), { shapePresentation });
  const hitTest = new FakeHitTest();
  const protectionView: ElementProtectionViewPort = { upsert: vi.fn(), remove: vi.fn(), destroy: vi.fn() };
  const protection = new ElementProtectionService(store, protectionView);
  const elements = new ElementServiceImpl(store, manager, binding, geometry, layers, refs, hitTest, { createId, protection });
  return { adapter, binding, elements, hitTest, layers, manager, protection, protectionView, refs, store };
}

describe('ElementService', () => {
  coversCapabilities('element-point', 'element-polyline', 'element-polygon', 'element-circle', 'layer-param-snapshot');

  it('通过公共保护 API 精确匹配含首尾空格的 Element ID', () => {
    const { elements, layers } = setup();
    const layer = layers.add({ kind: 'vector', id: 'business' });
    const elementId = '  protected-point  ';
    elements.add({
      id: elementId,
      layerId: layer.id,
      geometry: { type: 'point', controlPoints: [[10, 20]] }
    });

    expect(elements.setProtection(elementId, { protected: true, operatorName: ' 张三 ' })).toBe(true);
    expect(elements.getProtection(elementId)).toEqual({ elementId, protected: true, operatorName: '张三' });
    expect(elements.getProtection(elementId.trim())).toBeUndefined();
  });

  it('通过公共服务建立、读取和解除协同保护运行态', () => {
    const { elements, layers } = setup();
    const layer = layers.add({ kind: 'vector', id: 'business' });
    elements.add({
      id: 'protected-point',
      layerId: layer.id,
      geometry: { type: 'point', controlPoints: [[10, 20]] }
    });

    expect(elements.setProtection('protected-point', { protected: true, operatorName: '张三', revision: 1 })).toBe(true);
    expect(elements.getProtection('protected-point')).toEqual({
      elementId: 'protected-point',
      protected: true,
      operatorName: '张三',
      revision: 1
    });
    expect(elements.setProtection('protected-point', { protected: false, revision: 2 })).toBe(true);
    expect(elements.getProtection('protected-point')).toBeUndefined();
    expect(elements.setProtection('missing', { protected: true })).toBe(false);
  });

  it('passes the exact public ElementCreateInput and named ElementHit type fixture', () => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url));
    const fixture = fileURLToPath(new URL('./fixtures/ElementTypes.ts', import.meta.url));
    expect(() =>
      execFileSync(
        process.execPath,
        [
          tsc,
          '--ignoreConfig',
          '--noEmit',
          '--pretty',
          'false',
          '--strict',
          '--exactOptionalPropertyTypes',
          '--skipLibCheck',
          'false',
          '--types',
          'node',
          '--target',
          'ES2022',
          '--module',
          'ESNext',
          '--moduleResolution',
          'Bundler',
          fixture
        ],
        { cwd: root, encoding: 'utf8' }
      )
    ).not.toThrow();
  });

  it('derives type from geometry, applies defaults, and rejects a repeated top-level type', () => {
    const { elements, layers } = setup(['created']);
    const created = elements.add({ geometry: { type: 'point', controlPoints: [[1, 2]] } });

    expect(created.id).toBe('created');
    expect(created.state).toMatchObject({ id: 'created', type: 'point', layerId: 'default', visible: true });
    expect(Object.isFrozen(created.state)).toBe(true);
    expect(Object.isFrozen(created.state.geometry)).toBe(true);
    expect(created.state.style).toMatchObject({ symbol: { type: 'circle' } });
    expect(layers.get('default')?.state).toMatchObject({ kind: 'vector', wrapX: true, declutter: false });
    expect(() => elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] }, type: 'point' } as never)).toThrow(InvalidArgumentError);
    expect(() => elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] }, unknown: true } as never)).toThrow(InvalidArgumentError);
  });

  it('通过 get 保留结构化样式的顺时针度值，并只在 OpenLayers 投影中转换为弧度', () => {
    const { elements } = setup(['rotated-point', 'rotated-line']);
    const point = elements.add({
      geometry: { type: 'point', controlPoints: [[1, 2]] },
      style: {
        symbol: { type: 'icon', src: '/marker.png', rotation: 450 },
        text: { text: '朝向', rotation: -45 }
      }
    });
    const line = elements.add({
      geometry: {
        type: 'polyline',
        controlPoints: [
          [0, 0],
          [10, 0]
        ]
      },
      style: {
        strokes: [{ color: '#1677ff', width: 2 }],
        decorations: [{ type: 'arrow', placement: 'end', symbol: { type: 'icon', src: '/arrow.png', rotation: 30 } }]
      }
    });

    expect(elements.get(point.id)?.state.style).toMatchObject({
      symbol: { rotation: 450 },
      text: { rotation: -45 }
    });
    expect(elements.get(line.id)?.state.style).toMatchObject({ decorations: [{ symbol: { rotation: 30 } }] });

    const pointStyles = point.olFeature.getStyleFunction()?.(point.olFeature, 1);
    const resolvedPointStyles = pointStyles === undefined ? [] : Array.isArray(pointStyles) ? pointStyles : [pointStyles];
    expect(resolvedPointStyles[0]?.getImage()?.getRotation()).toBeCloseTo((Math.PI * 5) / 2);
    expect(resolvedPointStyles[0]?.getText()?.getRotation()).toBeCloseTo(-Math.PI / 4);

    const lineStyles = line.olFeature.getStyleFunction()?.(line.olFeature, 1);
    const resolvedLineStyles = lineStyles === undefined ? [] : Array.isArray(lineStyles) ? lineStyles : [lineStyles];
    expect(
      resolvedLineStyles
        .find((style) => style.getImage() !== null)
        ?.getImage()
        ?.getRotation()
    ).toBeCloseTo(Math.PI / 6);
  });

  it('accepts flat XY input at every element write boundary and keeps read state canonical', () => {
    const { elements } = setup(['point', 'line', 'circle', 'copy']);
    const pointInput: number[] = [120, 0];
    const lineInput: number[] = [120, 0, 110, 0];
    const center: number[] = [13_358_338.895, 0];

    const point = elements.add({ geometry: { type: 'point', controlPoints: pointInput } });
    const line = elements.add({ geometry: { type: 'polyline', controlPoints: lineInput } });
    const circle = elements.add({ geometry: { type: 'circle', center, radius: 1_000 } });

    expect(point.state.geometry).toEqual({ type: 'point', controlPoints: [[120, 0]] });
    expect(line.state.geometry).toEqual({
      type: 'polyline',
      controlPoints: [
        [120, 0],
        [110, 0]
      ]
    });
    expect(elements.get(line.id)?.state.geometry).toEqual(line.state.geometry);
    expect(circle.state.geometry).toEqual({ type: 'circle', center, radius: 1_000 });
    expect(pointInput).toEqual([120, 0]);
    expect(lineInput).toEqual([120, 0, 110, 0]);
    expect(Object.isFrozen(line.state.geometry)).toBe(true);
    expect(Object.isFrozen('controlPoints' in line.state.geometry ? line.state.geometry.controlPoints : [])).toBe(true);

    elements.update({ id: point.id }, { geometry: { type: 'point', controlPoints: [10, 20] } });
    expect(point.state.geometry).toEqual({ type: 'point', controlPoints: [[10, 20]] });
    point.update({ geometry: { type: 'point', controlPoints: [30, 40] } });
    expect(point.state.geometry).toEqual({ type: 'point', controlPoints: [[30, 40]] });

    const copy = elements.copy(point.id, { geometry: { type: 'point', controlPoints: [-1, -2] } });
    expect(copy.state.geometry).toEqual({ type: 'point', controlPoints: [[-1, -2]] });
  });

  it('rejects zero-sized Callout geometry at every public Element write boundary', () => {
    const { elements, store } = setup(['source']);
    const callout = {
      type: 'callout',
      anchor: [0, 0],
      center: [10, 10],
      size: [160, 60]
    } as const;
    const source = elements.add({ geometry: callout });
    const zeroSizedCallout = {
      type: 'callout',
      anchor: [0, 0],
      center: [10, 10],
      size: [0, 0]
    } as const;

    expect(() => elements.add({ geometry: zeroSizedCallout })).toThrow(InvalidArgumentError);
    expect(() => elements.update({ id: source.id }, { geometry: zeroSizedCallout })).toThrow(InvalidArgumentError);
    expect(() => elements.copy(source.id, { geometry: zeroSizedCallout })).toThrow(InvalidArgumentError);
    expect(() =>
      store.add({
        id: 'unmaterialized',
        type: 'callout',
        geometry: callout as never,
        style: source.state.style,
        layerId: source.state.layerId,
        visible: true
      })
    ).toThrow(InvalidArgumentError);
    expect(source.state.geometry).toEqual({ ...callout, referenceResolution: 1 });
  });

  it('materializes Callout resolution once and preserves each Element baseline across update and copy', () => {
    let resolution = 4;
    const presentation = createTestShapePresentation(() => resolution);
    const { elements } = setup(['first', 'second', 'copy', 'explicit'], identityShapeProjection, presentation);
    const first = elements.add({
      geometry: { type: 'callout', anchor: [0, 0], center: [10, 10], size: [160, 60] }
    });
    resolution = 2;
    const second = elements.add({
      geometry: { type: 'callout', anchor: [20, 20], center: [30, 30], size: [120, 50] }
    });

    expect(first.state.geometry).toMatchObject({ referenceResolution: 4 });
    expect(second.state.geometry).toMatchObject({ referenceResolution: 2 });

    resolution = 1;
    elements.update({ ids: [first.id, second.id] }, { geometry: { type: 'callout', anchor: [5, 5], center: [15, 15], size: [100, 40] } });
    expect(first.state.geometry).toMatchObject({ anchor: [5, 5], referenceResolution: 4 });
    expect(second.state.geometry).toMatchObject({ anchor: [5, 5], referenceResolution: 2 });

    const copy = elements.copy(first.id, {
      geometry: { type: 'callout', anchor: [8, 8], center: [18, 18], size: [90, 40] }
    });
    expect(copy.state.geometry).toMatchObject({ referenceResolution: 4 });

    const explicit = elements.add({
      geometry: { type: 'callout', anchor: [0, 0], center: [1, 1], size: [80, 40], referenceResolution: 8 }
    });
    expect(explicit.state.geometry).toMatchObject({ referenceResolution: 8 });
  });

  it('materializes Flag resolution once and preserves signed size across update and copy', () => {
    let resolution = 4;
    const presentation = createTestShapePresentation(() => resolution);
    const { elements } = setup(['flag', 'flag-copy', 'explicit-flag'], identityShapeProjection, presentation);
    const flag = elements.add({
      geometry: { type: 'rectangle-flag', poleBase: [10, 20], size: [-160, 120] }
    });

    expect(flag.state.geometry).toEqual({
      type: 'rectangle-flag',
      poleBase: [10, 20],
      size: [-160, 120],
      referenceResolution: 4
    });
    expect(Object.isFrozen(flag.state.geometry)).toBe(true);
    if (flag.state.geometry.type !== 'rectangle-flag') throw new Error('Expected a Rectangle Flag state');
    expect(Object.isFrozen(flag.state.geometry.poleBase)).toBe(true);
    expect(Object.isFrozen(flag.state.geometry.size)).toBe(true);

    resolution = 1;
    flag.update({ geometry: { type: 'rectangle-flag', poleBase: [30, 40], size: [90, 80] } });
    expect(flag.state.geometry).toEqual({
      type: 'rectangle-flag',
      poleBase: [30, 40],
      size: [90, 80],
      referenceResolution: 4
    });

    const copy = elements.copy(flag.id, {
      geometry: { type: 'rectangle-flag', poleBase: [50, 60], size: [-70, 100] }
    });
    expect(copy.state.geometry).toEqual({
      type: 'rectangle-flag',
      poleBase: [50, 60],
      size: [-70, 100],
      referenceResolution: 4
    });

    const explicit = elements.add({
      geometry: { type: 'triangle-flag', poleBase: [0, 0], size: [80, 100], referenceResolution: 8 }
    });
    expect(explicit.state.geometry).toMatchObject({ type: 'triangle-flag', referenceResolution: 8 });
  });

  it('rejects an unresolved Callout atomically when the current View has no valid resolution', () => {
    const presentation = createTestShapePresentation(() => Number.NaN);
    const { elements, store } = setup([], identityShapeProjection, presentation);

    expect(() =>
      elements.add({
        geometry: { type: 'callout', anchor: [0, 0], center: [10, 10], size: [160, 60] }
      })
    ).toThrow(InvalidArgumentError);
    expect(store.query()).toEqual([]);
  });

  it('exposes a frozen full arrow geometry and derives it from Element state instead of the mutable OL Feature', () => {
    const { elements } = setup(['arrow']);
    const arrow = elements.add({
      geometry: {
        type: 'fine-arrow',
        controlPoints: [
          [0, 0],
          [100, 0]
        ]
      }
    });

    const first = arrow.geometryDetails;
    expect(first.renderGeometry.type).toBe('polygon');
    if (first.renderGeometry.type !== 'polygon') throw new Error('Fine arrow should resolve to Polygon render geometry');
    const ring = first.renderGeometry.coordinates[0];
    expect(ring.length).toBeGreaterThan(5);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    const xs = ring.map(([x]) => x);
    const ys = ring.map(([, y]) => y);
    const extent = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
    expect(first.extent).toEqual(extent);
    expect(first.extentPoints).toEqual([
      [extent[0], extent[1]],
      [extent[2], extent[1]],
      [extent[2], extent[3]],
      [extent[0], extent[3]]
    ]);
    expect(first.rangePoints).toEqual(first.renderGeometry.coordinates);
    expect(first.controlPoints).toEqual([
      [0, 0],
      [100, 0]
    ]);
    const arrowStateGeometry = arrow.state.geometry;
    if (arrowStateGeometry.type !== 'fine-arrow') throw new Error('Fine arrow should expose control points');
    expect(first.controlPoints).not.toBe(arrowStateGeometry.controlPoints);
    expect(first.center).toBeNull();
    expect(first.radius).toBeNull();
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.renderGeometry)).toBe(true);
    expect(Object.isFrozen(first.renderGeometry.coordinates)).toBe(true);
    expect(first.renderGeometry.coordinates.every(Object.isFrozen)).toBe(true);
    expect(Object.isFrozen(first.extentPoints)).toBe(true);
    expect(first.extentPoints.every(Object.isFrozen)).toBe(true);
    expect(Object.isFrozen(first.rangePoints)).toBe(true);
    expect(Object.isFrozen(first.controlPoints)).toBe(true);
    expect(first.controlPoints?.every(Object.isFrozen)).toBe(true);

    const olGeometry = arrow.olFeature.getGeometry();
    expect(olGeometry).toBeInstanceOf(Polygon);
    if (!(olGeometry instanceof Polygon)) throw new Error('Fine arrow should bind an OL Polygon');
    olGeometry.setCoordinates([
      [
        [900, 900],
        [901, 900],
        [900, 901],
        [900, 900]
      ]
    ]);
    expect(arrow.geometryDetails).toEqual(first);

    arrow.update({
      geometry: {
        type: 'fine-arrow',
        controlPoints: [
          [0, 0],
          [200, 0]
        ]
      }
    });
    expect(arrow.geometryDetails.extent).not.toEqual(first.extent);
    expect(first.extent).toEqual([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  });

  it('reports Circle render radius and extent in View units while keeping business radius in meters', () => {
    const projection = Object.freeze<ShapeProjectionPort>({
      toViewState: (state) => (state.type === 'circle' ? Object.freeze({ type: 'circle', center: state.center, radius: state.radius * 2 }) : state),
      toElementState: (state) => state
    });
    const { elements } = setup(['circle'], projection);
    const circle = elements.add({ geometry: { type: 'circle', center: [10, 20], radius: 5 } });

    expect(circle.state.geometry).toEqual({ type: 'circle', center: [10, 20], radius: 5 });
    expect(circle.geometryDetails).toEqual({
      renderGeometry: { type: 'circle', center: [10, 20], radius: 10 },
      extent: [0, 10, 20, 30],
      extentPoints: [
        [0, 10],
        [20, 10],
        [20, 30],
        [0, 30]
      ],
      rangePoints: [],
      controlPoints: null,
      center: [10, 20],
      radius: { meters: 5, projected: 10 }
    });
    expect(Object.isFrozen(circle.geometryDetails.radius)).toBe(true);

    elements.hide({ id: circle.id });
    expect(circle.geometryDetails.extent).toEqual([0, 10, 20, 30]);
  });

  it('rejects malformed flat control points atomically and preserves nested XYZ input', () => {
    const { elements, store } = setup(['source']);
    const source = elements.add({ geometry: { type: 'point', controlPoints: [[1, 2, 3]] } });
    expect(source.state.geometry).toEqual({ type: 'point', controlPoints: [[1, 2, 3]] });
    const before = store.query();
    const sparse = new Array<number>(2);
    sparse[0] = 1;

    expect(() => elements.add({ geometry: { type: 'point', controlPoints: [0, 0, 1] } })).toThrow(InvalidArgumentError);
    expect(() => elements.add({ geometry: { type: 'point', controlPoints: [0, Number.POSITIVE_INFINITY] } })).toThrow(InvalidArgumentError);
    expect(() => elements.update({ id: source.id }, { geometry: { type: 'point', controlPoints: [0, Number.NaN] } })).toThrow(InvalidArgumentError);
    expect(() => source.update({ geometry: { type: 'point', controlPoints: sparse } })).toThrow(InvalidArgumentError);
    expect(() => elements.copy(source.id, { geometry: { type: 'point', controlPoints: [0, [1, 1]] } as never })).toThrow(InvalidArgumentError);
    expect(store.query()).toEqual(before);
  });

  it('rejects geometry accessors without invoking them', () => {
    const { elements } = setup();
    let getterCalls = 0;
    const geometry = {} as Record<PropertyKey, unknown>;
    Object.defineProperty(geometry, 'type', {
      enumerable: true,
      get() {
        getterCalls += 1;
        return 'point';
      }
    });

    expect(() => elements.add({ geometry } as never)).toThrow(InvalidArgumentError);
    expect(getterCalls).toBe(0);
    expect(elements.query()).toEqual([]);
  });

  it('snapshots update and copy geometry without invoking accessors or Proxy get traps', () => {
    const { elements } = setup(['source']);
    const source = elements.add({
      geometry: { type: 'callout', anchor: [0, 0], center: [10, 10], size: [160, 60] }
    });
    const zeroSizedCallout = {
      type: 'callout',
      anchor: [0, 0],
      center: [10, 10],
      size: [0, 0]
    } as const;

    let patchGeometryGetterCalls = 0;
    const patch = {} as Record<PropertyKey, unknown>;
    Object.defineProperty(patch, 'geometry', {
      enumerable: true,
      get() {
        patchGeometryGetterCalls += 1;
        return zeroSizedCallout;
      }
    });
    expect(() => elements.update({ id: source.id }, patch as never)).toThrow(InvalidArgumentError);
    expect(() => elements.copy(source.id, patch as never)).toThrow(InvalidArgumentError);
    expect(patchGeometryGetterCalls).toBe(0);

    let geometryGetterCalls = 0;
    const accessorGeometry = { anchor: [0, 0], center: [10, 10], size: [0, 0] } as Record<PropertyKey, unknown>;
    Object.defineProperty(accessorGeometry, 'type', {
      enumerable: true,
      get() {
        geometryGetterCalls += 1;
        return 'callout';
      }
    });
    expect(() => elements.update({ id: source.id }, { geometry: accessorGeometry } as never)).toThrow(InvalidArgumentError);
    expect(() => elements.copy(source.id, { geometry: accessorGeometry } as never)).toThrow(InvalidArgumentError);
    expect(geometryGetterCalls).toBe(0);

    let proxyGetCalls = 0;
    const proxyGeometry = new Proxy(zeroSizedCallout, {
      get(target, key, receiver) {
        proxyGetCalls += 1;
        return Reflect.get(target, key, receiver);
      }
    });
    expect(() => elements.update({ id: source.id }, { geometry: proxyGeometry })).toThrow(InvalidArgumentError);
    expect(() => elements.copy(source.id, { geometry: proxyGeometry })).toThrow(InvalidArgumentError);
    expect(proxyGetCalls).toBe(0);
    expect(source.state.geometry).toEqual({
      type: 'callout',
      anchor: [0, 0],
      center: [10, 10],
      size: [160, 60],
      referenceResolution: 1
    });
  });

  it('supports named vector layers and rejects explicit missing/non-vector targets', () => {
    const { elements, layers } = setup(['named']);
    layers.add({ kind: 'vector', id: 'business', wrapX: false });
    layers.add({ kind: 'tile', id: 'tiles', preset: 'osm' });

    expect(elements.add({ geometry: { type: 'circle', center: [0, 0], radius: 2 }, layerId: 'business' }).state.layerId).toBe('business');
    expect(() => elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] }, layerId: 'missing' })).toThrow(InvalidArgumentError);
    expect(() => elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] }, layerId: 'tiles' })).toThrow(InvalidArgumentError);
  });

  it('queries, updates, copies, hides, shows, removes, and clears with frozen arrays', () => {
    const { elements } = setup(['one', 'two', 'copy']);
    elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] }, module: 'group', data: { value: 1 } });
    elements.add({
      geometry: {
        type: 'polyline',
        controlPoints: [
          [0, 0],
          [1, 1]
        ]
      },
      module: 'group',
      data: { value: 2 }
    });

    const queried = elements.query<{ value: number }>({ module: 'group' });
    expect(Object.isFrozen(queried)).toBe(true);
    expect(queried.map(({ id }) => id)).toEqual(['one', 'two']);
    expect(elements.get('one')).toBe(queried[0]);
    const updated = elements.update({ module: 'group' }, { data: { value: 3 } });
    expect(Object.isFrozen(updated)).toBe(true);
    expect(updated.every(({ state }) => state.data?.value === 3)).toBe(true);
    const copied = elements.copy<{ value: number }>('one', { module: 'copy' });
    expect(copied.id).toBe('copy');
    expect(elements.hide({ id: 'one' })[0].state.visible).toBe(false);
    expect(elements.show({ id: 'one' })[0].state.visible).toBe(true);
    expect(elements.remove({ module: 'copy' })).toBe(1);
    elements.clear();
    expect(elements.query()).toEqual([]);
  });

  it('uses the same destructive selector guard for every batch entry', () => {
    const { elements } = setup(['one']);
    elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] } });

    expect(() => elements.update({} as never, { visible: false })).toThrow(InvalidSelectorError);
    expect(() => elements.remove({} as never)).toThrow(InvalidSelectorError);
    expect(() => elements.hide({} as never)).toThrow(InvalidSelectorError);
    expect(() => elements.show({} as never)).toThrow(InvalidSelectorError);
    expect(elements.query()).toHaveLength(1);
  });

  it('atomically rejects invalid structured and cross-Earth native style states', () => {
    const { elements, store } = setup(['valid', 'invalid']);
    const otherRefs = new NativeRefRegistry();
    const valid = elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] } });
    const before = store.query();

    expect(() => elements.add({ geometry: { type: 'point', controlPoints: [[1, 1]] }, style: { symbol: { type: 'circle', radius: -1 } } })).toThrow(
      InvalidArgumentError
    );
    expect(() => valid.update({ style: otherRefs.registerStyle(new Style()) })).toThrow(ObjectDisposedError);
    expect(store.query()).toEqual(before);
  });

  it('preflights missing adapter vector sources through public add/update without Store changes or notifications', () => {
    const { adapter, elements, layers, store } = setup(['existing', 'blocked']);
    layers.add({ kind: 'vector', id: 'second' });
    const existing = elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] } });
    const notification = vi.fn();
    store.subscribe(notification);
    adapter.detach('second');
    const before = store.query();

    expect(() => elements.add({ geometry: { type: 'point', controlPoints: [[1, 1]] }, layerId: 'second' })).toThrow();
    expect(() => existing.update({ layerId: 'second' })).toThrow();
    expect(store.query()).toEqual(before);
    expect(notification).not.toHaveBeenCalled();
  });

  it('accepts a native style at creation and preserves exact identity on the Feature', () => {
    const { elements } = setup(['native']);
    const style = new Style();
    const element = elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] }, style: { nativeStyle: style } });

    expect(element.olFeature.getStyle()).toBe(style);
    expect(isNativeStyleRef(element.state.style)).toBe(true);
    expect(element.geometryDetails).toEqual({
      renderGeometry: { type: 'point', coordinates: [0, 0] },
      extent: [0, 0, 0, 0],
      extentPoints: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0]
      ],
      rangePoints: [[[0, 0]]],
      controlPoints: [[0, 0]],
      center: null,
      radius: null
    });
  });

  it('binds handles to a Feature generation and never resurrects them after same-id re-add', () => {
    const { elements } = setup();
    const old = elements.add({ id: 'same', geometry: { type: 'point', controlPoints: [[0, 0]] } });
    const oldFeature = old.olFeature;
    old.remove();
    expect(() => old.remove()).not.toThrow();
    const current = elements.add({ id: 'same', geometry: { type: 'point', controlPoints: [[1, 1]] } });

    expect(current.olFeature).not.toBe(oldFeature);
    expect(() => old.state).toThrow(ObjectDisposedError);
    expect(() => old.geometryDetails).toThrow(ObjectDisposedError);
    expect(() => old.olFeature).toThrow(ObjectDisposedError);
    expect(() => old.update({ visible: false })).toThrow(ObjectDisposedError);
    expect(elements.get('same')).not.toBe(old);
    expect(() => new Element()).toThrow(InvalidArgumentError);
    const constructorArgs: ConstructorParameters<typeof Element> = [];
    expect(constructorArgs).toEqual([]);
  });

  it('wraps only current consistent hit ids and rejects foreign handles for extents', () => {
    const first = setup(['first']);
    const second = setup(['second']);
    const element = first.elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] } });
    first.hitTest.hit = { elementId: 'first', layerId: 'default' };
    first.hitTest.extent = [1, 2, 3, 4];

    const hit: ElementHit | undefined = first.elements.atPixel([10, 20]);
    expect(hit).toMatchObject({ element: { id: 'first' }, layer: { id: 'default' } });
    first.hitTest.hit = { elementId: 'missing', layerId: 'default' };
    expect(first.elements.atPixel([10, 20])).toBeUndefined();
    first.hitTest.hit = { elementId: 'first', layerId: 'missing' };
    expect(first.elements.atPixel([10, 20])).toBeUndefined();
    first.hitTest.hit = { elementId: 'first', layerId: 'default' };
    expect(first.elements.getScreenExtent(element)).toEqual([1, 2, 3, 4]);
    expect(first.elements.getScreenExtent('missing')).toBeUndefined();
    const foreign = second.elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] } });
    expect(() => first.elements.getScreenExtent(foreign)).toThrow(InvalidArgumentError);
  });

  it('recreates the default layer after an explicit clear on the next implicit add', () => {
    const { elements, layers } = setup(['after-clear']);
    layers.clear();
    expect(layers.get('default')).toBeUndefined();

    expect(
      elements.add({
        geometry: {
          type: 'polygon',
          controlPoints: [
            [0, 0],
            [2, 0],
            [1, 1]
          ]
        }
      }).state.layerId
    ).toBe('default');
    expect(layers.get('default')).toBeDefined();
  });

  it('invalidates existing handles when clear removes every element', () => {
    const { elements } = setup(['cleared']);
    const element = elements.add({ geometry: { type: 'point', controlPoints: [[0, 0]] } });
    elements.clear();

    expect(() => element.state).toThrow(ObjectDisposedError);
    expect(() => element.geometryDetails).toThrow(ObjectDisposedError);
    expect(() => element.olFeature).toThrow(ObjectDisposedError);
    expect(() => element.remove()).toThrow(ObjectDisposedError);
  });
});
