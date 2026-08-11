import Collection from 'ol/Collection.js';
import type Feature from 'ol/Feature.js';
import type Geometry from 'ol/geom/Geometry.js';
import Point from 'ol/geom/Point.js';
import type BaseLayer from 'ol/layer/Base.js';
import VectorLayer from 'ol/layer/Vector.js';
import type Map from 'ol/Map.js';
import type VectorSource from 'ol/source/Vector.js';
import CircleStyle from 'ol/style/Circle.js';
import View from 'ol/View.js';
import { describe, expect, it, vi } from 'vitest';
import type { PrintPageRenderer } from '../src/adapters/dom/PrintPageRenderer.js';
import type { PrintBoxSelectionAdapter } from '../src/adapters/openlayers/PrintBoxSelectionAdapter.js';
import { FeatureBinding } from '../src/adapters/openlayers/FeatureBinding.js';
import { GeometryCodec } from '../src/adapters/openlayers/GeometryCodec.js';
import { LayerAdapter } from '../src/adapters/openlayers/LayerAdapter.js';
import type { PrintLegendGraphicRenderer } from '../src/adapters/openlayers/PrintLegendGraphicRenderer.js';
import { PrintMapRenderer, type PrintMapSnapshot } from '../src/adapters/openlayers/PrintMapRenderer.js';
import type { PrintViewAdapter } from '../src/adapters/openlayers/PrintViewAdapter.js';
import { NativeRefRegistry } from '../src/adapters/openlayers/NativeRefRegistry.js';
import { StyleCompiler } from '../src/adapters/openlayers/style/StyleCompiler.js';
import { basicShapeDefinitions } from '../src/builtins/shapes/basic.js';
import { ElementStore } from '../src/core/element/ElementStore.js';
import { PrintError } from '../src/core/errors.js';
import { LayerManager } from '../src/core/layer/LayerManager.js';
import type { PrintMapSnapshotPort } from '../src/core/ports/PrintMapSnapshotPort.js';
import type { PrintLegendSymbolSpec, PrintSpec } from '../src/core/print/types.js';
import { ShapeRegistry } from '../src/core/shape/ShapeRegistry.js';
import { PrintFacadeImpl } from '../src/facade/PrintFacade.js';
import type { AnimationManagerImpl } from '../src/services/animation/AnimationManager.js';
import { PrintLegendBuilder } from '../src/services/print/PrintLegendBuilder.js';
import { PrintSnapshotService } from '../src/services/print/PrintSnapshotService.js';
import { identityShapeProjection } from './helpers/shapeProjection.js';
import { testShapePresentation } from './helpers/shapePresentation.js';

const printSpec: PrintSpec = {
  range: { source: { mode: 'view' }, scale: { mode: 'fit' } },
  paper: { size: 'A4', orientation: 'landscape', marginMm: 10, dpi: 96 },
  layout: { title: '隔离打印', subtitle: '活动地图保持不变' },
  legend: { mode: 'auto', showCounts: true }
};

describe('打印零副作用集成', () => {
  it('keeps the active Element and OpenLayers object graph unchanged after success and a structured-resource failure', async () => {
    const shapes = new ShapeRegistry(basicShapeDefinitions);
    const store = new ElementStore(shapes);
    const nativeRefs = new NativeRefRegistry();
    const activeLayers = new Collection<BaseLayer>();
    const activeInteractions = new Collection<object>([{ id: 'active-interaction' }]);
    const view = new View({ projection: 'EPSG:3857', center: [0, 0], resolution: 1, rotation: 0.2 });
    const activeMapRender = vi.fn();
    const map = {
      getLayers: () => activeLayers,
      getInteractions: () => activeInteractions,
      getView: () => view,
      render: activeMapRender
    } as unknown as Map;
    const layerAdapter = new LayerAdapter(map, nativeRefs);
    const layers = new LayerManager(store, layerAdapter);
    layers.ensureDefaultVector();
    store.add({
      id: 'active-point',
      type: 'point',
      geometry: { type: 'point', controlPoints: [[0, 0]] },
      style: {
        symbol: {
          type: 'circle',
          radius: 8,
          fill: { type: 'solid', color: '#1677ff' },
          stroke: { color: '#0f172a', width: 2 }
        },
        text: { text: '活动地图文字', offsetY: 18, fill: { type: 'solid', color: '#111827' } }
      },
      module: 'print-isolation',
      layerId: 'default',
      visible: true
    });
    const styles = new StyleCompiler(nativeRefs);
    const binding = new FeatureBinding(store, layerAdapter, new GeometryCodec(shapes, identityShapeProjection, testShapePresentation), styles, {
      shapePresentation: testShapePresentation
    });
    const geometryHit = {
      intersectsFootprint: () => true,
      isVisibleAt: () => true,
      renderOrderOf: () => 0
    };
    const legendBuilder = new PrintLegendBuilder({ store, layers, shapes, geometryHit });
    const animations = {
      presentationRevision: 9,
      subscribePresentationChanges: () => () => undefined,
      capturePresentationSnapshot: vi.fn(() => ({ revision: 9, capturedAt: 100, elements: [] }))
    } as unknown as AnimationManagerImpl;
    const renderer = new PrintMapRenderer(map, { layers, layerAdapter, binding, animations, styles });
    const feature = binding.requireFeature('active-point');
    const activeLayer = layerAdapter.requireLayer('default') as VectorLayer<VectorSource<Feature<Geometry>>>;
    const activeSource = activeLayer.getSource();
    if (activeSource === null) throw new Error('active vector source is unavailable');
    const snapshotStates: Array<{ destroyed: boolean; isolated: boolean }> = [];
    const bitmapStates: Array<{ destroyed: boolean }> = [];
    const mapRenderer = createMapRendererPort(renderer, snapshotStates, bitmapStates, { feature, layer: activeLayer, source: activeSource });
    const snapshot = new PrintSnapshotService({ store, mapRenderer, legendBuilder, animations });
    let failStructuredGraphics = false;
    const graphicResourceStates: Array<{ destroyed: boolean }> = [];
    const legendGraphicRenderer = {
      prepare: vi.fn(async (legend: { readonly items: readonly { readonly symbol: PrintLegendSymbolSpec }[] }) => {
        expect(legend.items.some((item) => item.symbol.kind === 'structured')).toBe(true);
        if (failStructuredGraphics) throw new PrintError('resource-load-failed', 'controlled structured legend failure');
        const state = { destroyed: false };
        graphicResourceStates.push(state);
        return {
          resolve: (symbol: Readonly<PrintLegendSymbolSpec>) => (symbol.kind === 'structured' ? ({} as CanvasImageSource) : undefined),
          resourceDescriptors: [],
          destroy: () => {
            state.destroyed = true;
          }
        };
      }),
      destroy: vi.fn()
    } as unknown as PrintLegendGraphicRenderer;
    const pageRenderer = {
      fontSamples: () => [],
      render: vi.fn(() => ({
        width: 1123,
        height: 794,
        toBlob: (callback: BlobCallback) => callback(new Blob(['png'], { type: 'image/png' }))
      })),
      release: vi.fn(),
      destroy: vi.fn()
    } as unknown as PrintPageRenderer;
    const printView = createPrintView(view);
    const facade = new PrintFacadeImpl({
      target: {} as HTMLElement,
      view: printView,
      boxSelection: { select: vi.fn(), cancel: vi.fn(), destroy: vi.fn() } as unknown as PrintBoxSelectionAdapter,
      mapRenderer: mapRenderer as unknown as PrintMapRenderer,
      snapshot: snapshot as never,
      pageRenderer,
      browserPrint: { available: false, print: vi.fn(), destroy: vi.fn() } as never,
      legendBuilder,
      legendGraphicRenderer
    });

    const setGeometry = vi.spyOn(feature, 'setGeometry');
    const setStyle = vi.spyOn(feature, 'setStyle');
    const before = captureActiveGraph({
      store,
      feature,
      activeLayer,
      activeSource,
      activeLayers,
      activeInteractions,
      view
    });

    try {
      const session = facade.create({ initialSpec: printSpec });
      expect(session.validation.issues).toEqual([]);
      await expect(session.preview({ quality: 'final' })).resolves.toMatchObject({ blob: expect.objectContaining({ type: 'image/png' }) });
      expectActiveGraphUnchanged(before, captureActiveGraph({ store, feature, activeLayer, activeSource, activeLayers, activeInteractions, view }));

      failStructuredGraphics = true;
      session.update({ ...printSpec, layout: { ...printSpec.layout, title: '受控失败后的隔离打印' } });
      await expect(session.preview({ quality: 'final' })).rejects.toMatchObject({ code: 'resource-load-failed' });
      expectActiveGraphUnchanged(before, captureActiveGraph({ store, feature, activeLayer, activeSource, activeLayers, activeInteractions, view }));

      expect(setGeometry).not.toHaveBeenCalled();
      expect(setStyle).not.toHaveBeenCalled();
      expect(snapshotStates).toHaveLength(2);
      expect(snapshotStates.every((state) => state.destroyed)).toBe(true);
      expect(snapshotStates.every((state) => state.isolated)).toBe(true);
      expect(bitmapStates).toEqual([{ destroyed: true }]);
      expect(graphicResourceStates).toEqual([{ destroyed: true }]);
      expect(activeMapRender).not.toHaveBeenCalled();

      facade.destroy();
      expectActiveGraphUnchanged(before, captureActiveGraph({ store, feature, activeLayer, activeSource, activeLayers, activeInteractions, view }));
      expect(setGeometry).not.toHaveBeenCalled();
      expect(setStyle).not.toHaveBeenCalled();
      expect(activeMapRender).not.toHaveBeenCalled();
    } finally {
      facade.destroy();
      binding.destroy();
      layers.destroy();
      layerAdapter.destroy();
      store.destroy();
      nativeRefs.destroy();
    }
  });
});

interface ActiveGraphInput {
  readonly store: ElementStore;
  readonly feature: Feature<Geometry>;
  readonly activeLayer: VectorLayer<VectorSource<Feature<Geometry>>>;
  readonly activeSource: VectorSource<Feature<Geometry>>;
  readonly activeLayers: Collection<BaseLayer>;
  readonly activeInteractions: Collection<object>;
  readonly view: View;
}

function captureActiveGraph(input: Readonly<ActiveGraphInput>) {
  const geometry = input.feature.getGeometry();
  return {
    elementReference: input.store.resolve('active-point'),
    elementValue: input.store.get('active-point'),
    featureReference: input.feature,
    geometryReference: geometry,
    geometryCoordinates: geometry instanceof Point ? [...geometry.getCoordinates()] : undefined,
    geometryExtent: geometry === undefined ? undefined : [...geometry.getExtent()],
    styleFunctionReference: input.feature.getStyleFunction(),
    styleValue: activeStyleValue(input.feature, input.view.getResolution() ?? 1),
    revisions: {
      feature: input.feature.getRevision(),
      geometry: input.feature.getGeometry()?.getRevision(),
      layer: input.activeLayer.getRevision(),
      source: input.activeSource.getRevision(),
      layers: input.activeLayers.getRevision(),
      interactions: input.activeInteractions.getRevision(),
      view: input.view.getRevision()
    },
    layerReference: input.activeLayer,
    sourceReference: input.activeSource,
    sourceFeatures: [...input.activeSource.getFeatures()],
    mapLayers: [...input.activeLayers.getArray()],
    interactions: [...input.activeInteractions.getArray()],
    layerState: {
      visible: input.activeLayer.getVisible(),
      opacity: input.activeLayer.getOpacity(),
      zIndex: input.activeLayer.getZIndex()
    },
    viewState: {
      center: [...(input.view.getCenter() ?? [])],
      resolution: input.view.getResolution(),
      rotation: input.view.getRotation()
    }
  };
}

function expectActiveGraphUnchanged(before: ReturnType<typeof captureActiveGraph>, after: ReturnType<typeof captureActiveGraph>): void {
  expect(after.elementReference).toBe(before.elementReference);
  expect(after.elementValue).toEqual(before.elementValue);
  expect(after.featureReference).toBe(before.featureReference);
  expect(after.geometryReference).toBe(before.geometryReference);
  expect(after.geometryCoordinates).toEqual(before.geometryCoordinates);
  expect(after.geometryExtent).toEqual(before.geometryExtent);
  expect(after.styleFunctionReference).toBe(before.styleFunctionReference);
  expect(after.styleValue).toEqual(before.styleValue);
  expect(after.revisions).toEqual(before.revisions);
  expect(after.layerReference).toBe(before.layerReference);
  expect(after.sourceReference).toBe(before.sourceReference);
  expectSameReferences(after.sourceFeatures, before.sourceFeatures);
  expectSameReferences(after.mapLayers, before.mapLayers);
  expectSameReferences(after.interactions, before.interactions);
  expect(after.layerState).toEqual(before.layerState);
  expect(after.viewState).toEqual(before.viewState);
}

function expectSameReferences(after: readonly unknown[], before: readonly unknown[]): void {
  expect(after).toHaveLength(before.length);
  for (const [index, value] of after.entries()) expect(value).toBe(before[index]);
}

function activeStyleValue(feature: Feature<Geometry>, resolution: number) {
  const resolved = feature.getStyleFunction()?.(feature, resolution);
  const styles = resolved === undefined ? [] : Array.isArray(resolved) ? resolved : [resolved];
  return styles.map((style) => {
    const image = style.getImage();
    const circle = image instanceof CircleStyle ? image : undefined;
    return {
      fill: style.getFill()?.getColor(),
      stroke: style.getStroke()?.getColor(),
      circle: circle === undefined ? undefined : { radius: circle.getRadius(), fill: circle.getFill()?.getColor(), stroke: circle.getStroke()?.getColor() },
      text: style.getText()?.getText(),
      textOffsetY: style.getText()?.getOffsetY(),
      zIndex: style.getZIndex()
    };
  });
}

function createMapRendererPort(
  renderer: PrintMapRenderer,
  snapshotStates: Array<{ destroyed: boolean; isolated: boolean }>,
  bitmapStates: Array<{ destroyed: boolean }>,
  active: Readonly<{
    feature: Feature<Geometry>;
    layer: VectorLayer<VectorSource<Feature<Geometry>>>;
    source: VectorSource<Feature<Geometry>>;
  }>
): PrintMapSnapshotPort<PrintMapSnapshot> & Pick<PrintMapRenderer, 'renderSnapshot' | 'destroy'> {
  return {
    subscribe: (listener) => renderer.subscribe(listener),
    validationIssues: (plan, factory) => renderer.validationIssues(plan, factory),
    capture: (plan, options, factory) => {
      const captured = renderer.capture(plan, options, factory);
      const frozenLayer = captured.layers.find((layer): layer is VectorLayer<VectorSource<Feature<Geometry>>> => layer instanceof VectorLayer);
      const frozenSource = frozenLayer?.getSource();
      const frozenFeature = frozenSource?.getFeatureById('active-point');
      const state = {
        destroyed: false,
        isolated:
          frozenLayer !== undefined &&
          frozenLayer !== active.layer &&
          frozenSource !== active.source &&
          frozenFeature !== undefined &&
          frozenFeature !== null &&
          frozenFeature !== active.feature
      };
      snapshotStates.push(state);
      return Object.freeze({
        revision: captured.revision,
        ...(captured.animationRevision === undefined ? {} : { animationRevision: captured.animationRevision }),
        ...(captured.capturedAt === undefined ? {} : { capturedAt: captured.capturedAt }),
        expectedRenderableLeafCount: captured.expectedRenderableLeafCount,
        fontSamples: captured.fontSamples,
        layers: captured.layers,
        projection: captured.projection,
        get destroyed() {
          return state.destroyed;
        },
        destroy() {
          if (state.destroyed) return;
          state.destroyed = true;
          captured.destroy();
        }
      });
    },
    renderSnapshot: vi.fn(async () => {
      const state = { destroyed: false };
      bitmapStates.push(state);
      return Object.freeze({
        canvas: {} as HTMLCanvasElement,
        widthPx: 100,
        heightPx: 100,
        destroy() {
          state.destroyed = true;
        }
      });
    }),
    destroy: () => renderer.destroy()
  };
}

function createPrintView(view: View): PrintViewAdapter {
  return {
    snapshot: () => {
      const center = view.getCenter() ?? [0, 0];
      const resolution = view.getResolution() ?? 1;
      const rotation = view.getRotation();
      return {
        revision: 1,
        projectionCode: view.getProjection().getCode(),
        center: [center[0], center[1]],
        sourceExtent: [-100, -100, 100, 100],
        footprint: [
          [-100, 100],
          [100, 100],
          [100, -100],
          [-100, -100]
        ],
        resolution,
        rotation,
        metersPerViewUnit: 1,
        scaleVariesByPosition: false,
        northAngle: 0
      };
    },
    metersPerViewUnitAt: () => 1,
    northAngleAt: () => 0,
    subscribe: () => () => undefined,
    destroy: vi.fn()
  } as unknown as PrintViewAdapter;
}
