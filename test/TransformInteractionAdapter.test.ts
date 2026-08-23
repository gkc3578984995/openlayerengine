import Collection from 'ol/Collection.js';
import Feature from 'ol/Feature.js';
import Geometry from 'ol/geom/Geometry.js';
import LineString from 'ol/geom/LineString.js';
import MultiPoint from 'ol/geom/MultiPoint.js';
import Point from 'ol/geom/Point.js';
import Polygon from 'ol/geom/Polygon.js';
import type Interaction from 'ol/interaction/Interaction.js';
import type BaseLayer from 'ol/layer/Base.js';
import VectorLayer from 'ol/layer/Vector.js';
import type OlMap from 'ol/Map.js';
import Observable from 'ol/Observable.js';
import BaseEvent from 'ol/events/Event.js';
import { clearUserProjection, fromUserCoordinate, getUserProjection, setUserProjection } from 'ol/proj.js';
import VectorSource from 'ol/source/Vector.js';
import Style from 'ol/style/Style.js';
import View from 'ol/View.js';
import { describe, expect, it, vi } from 'vitest';
import type { FeatureBinding } from '../src/adapters/openlayers/FeatureBinding.js';
import {
  editControlAnchorActiveStyle,
  editControlAnchorHoverStyle,
  editControlAnchorPointStyle,
  editInsertionAnchorPointStyle,
  editInsertionAnchorHoverStyle
} from '../src/adapters/openlayers/interactions/EditAnchorVisuals.js';
import { TransformInteractionAdapter } from '../src/adapters/openlayers/interactions/TransformInteractionAdapter.js';
import { PresentedGeometryCollection } from '../src/adapters/openlayers/PresentedGeometryCollection.js';
import { PresentedPolygonGeometry } from '../src/adapters/openlayers/PresentedPolygonGeometry.js';
import type { StyleCompiler } from '../src/adapters/openlayers/style/StyleCompiler.js';
import type { TransformHitTest } from '../src/adapters/openlayers/transform/HitTest.js';
import type { LayerRenderPort } from '../src/core/ports/LayerRenderPort.js';
import type { TransformInteractionOptions, TransformInteractionTarget } from '../src/core/ports/TransformInteractionPort.js';

const handleMetadata = 'ol-engine-transform-handle';

class MapHarness extends Observable {
  readonly layers = new Collection<BaseLayer>();
  readonly interactions = new Collection<Interaction>();
  readonly viewport = new EventTarget();
  readonly view: View;
  hitHandleKey: string | undefined;

  constructor(options: Readonly<{ projection?: string; center?: readonly [number, number]; resolution?: number }> = {}) {
    super();
    this.view = new View({
      projection: options.projection ?? 'EPSG:4326',
      center: [...(options.center ?? [0, 0])],
      ...(options.resolution === undefined ? { zoom: 2 } : { resolution: options.resolution }),
      multiWorld: true
    });
  }

  addLayer(layer: BaseLayer): void {
    this.layers.push(layer);
  }

  removeLayer(layer: BaseLayer): BaseLayer | undefined {
    return this.layers.remove(layer);
  }

  addInteraction(interaction: Interaction): void {
    this.interactions.push(interaction);
    interaction.setMap(this as unknown as OlMap);
  }

  removeInteraction(interaction: Interaction): Interaction | undefined {
    const removed = this.interactions.remove(interaction);
    if (removed !== undefined) interaction.setMap(null);
    return removed;
  }

  getViewport(): HTMLElement {
    return this.viewport as unknown as HTMLElement;
  }

  getView(): View {
    return this.view;
  }

  getCoordinateFromPixelInternal(pixel: readonly number[]): [number, number] {
    if (getUserProjection() === null) return [pixel[0], pixel[1]];
    const coordinate = fromUserCoordinate([...pixel], this.view.getProjection());
    return [coordinate[0], coordinate[1]];
  }

  forEachFeatureAtPixel<T>(
    _pixel: readonly number[],
    callback: (feature: Feature<Geometry>, layer: BaseLayer) => T,
    options: Readonly<{ layerFilter?: (layer: BaseLayer) => boolean }> = {}
  ): T | undefined {
    for (const layer of this.layers.getArray()) {
      if (options.layerFilter?.(layer) === false || !(layer instanceof VectorLayer)) continue;
      const source = (layer as VectorLayer<VectorSource<Feature<Geometry>>>).getSource();
      if (source === null) continue;
      for (const feature of source.getFeatures()) {
        const metadata = feature.get(handleMetadata) as Readonly<{ key?: unknown }> | undefined;
        if (metadata?.key !== this.hitHandleKey) continue;
        return callback(feature, layer);
      }
    }
    return undefined;
  }
}

const options: TransformInteractionOptions = {
  hitTolerance: 2,
  translate: 'feature',
  scale: true,
  stretch: true,
  rotate: true,
  translateBBox: false,
  noFlip: true,
  keepRectangle: false,
  buffer: 16,
  pointRadius: 8
};

describe('TransformInteractionAdapter', () => {
  it('accepts only singleclick events whose immediate click source was observed after the Transform session opened', () => {
    const map = new MapHarness();
    const hitTest = { atPixel: vi.fn(() => [{ elementId: 'candidate', layerId: 'default' }]) } as unknown as TransformHitTest;
    const listener = vi.fn();
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, hitTest, {} as FeatureBinding, {} as StyleCompiler, {} as LayerRenderPort);
    let handle: ReturnType<TransformInteractionAdapter['open']> | undefined;
    map.once('click', () => {
      handle = adapter.open('transform-stale-singleclick', options, listener);
    });
    const staleSource = new Event('pointerdown');
    map.dispatchEvent(mapPointerEvent('click', [3, 4], staleSource));
    if (handle === undefined) throw new Error('Transform interaction did not open from the map click.');
    try {
      map.dispatchEvent(mapPointerEvent('singleclick', [3, 4], staleSource));
      expect(hitTest.atPixel).not.toHaveBeenCalled();
      expect(listener).not.toHaveBeenCalled();

      const freshSource = new Event('pointerdown');
      map.dispatchEvent(mapPointerEvent('click', [7, 8], freshSource));
      map.dispatchEvent(mapPointerEvent('singleclick', [7, 8], freshSource));
      expect(hitTest.atPixel).toHaveBeenNthCalledWith(1, [7, 8], options.hitTolerance);
      expect(listener).toHaveBeenNthCalledWith(1, { type: 'select-request', pixel: [7, 8], candidateIds: ['candidate'] });

      map.dispatchEvent(mapPointerEvent('singleclick', [9, 10], freshSource));
      expect(hitTest.atPixel).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      handle.destroy();
    }
  });

  it.each(['click', 'singleclick'])('removes map listeners when %s registration mutates before throwing', (failureType) => {
    const map = new MapHarness();
    const installationFailure = new Error(`${failureType} installation failed`);
    const nativeOn = map.on.bind(map) as unknown as (type: string, listener: (event: unknown) => void) => unknown;
    vi.spyOn(map, 'on').mockImplementation(((type: string, listener: (event: unknown) => void) => {
      const key = nativeOn(type, listener);
      if (type === failureType) throw installationFailure;
      return key;
    }) as never);
    const adapter = new TransformInteractionAdapter(
      map as unknown as OlMap,
      { atPixel: () => [] } as unknown as TransformHitTest,
      {} as FeatureBinding,
      {} as StyleCompiler,
      {} as LayerRenderPort
    );

    expect(() => adapter.open('transform-singleclick', options, vi.fn())).toThrow(installationFailure);
    expect(map.interactions.getLength()).toBe(0);
    expect(map.getListeners('click') ?? []).toHaveLength(0);
    expect(map.getListeners('singleclick') ?? []).toHaveLength(0);
    expect(map.layers.getLength()).toBe(0);
  });

  it('removes the interaction, map listener, viewport listener, and handle layer after a partial open failure', () => {
    const map = new MapHarness();
    const installationFailure = new Error('contextmenu installation failed');
    const nativeAdd = map.viewport.addEventListener.bind(map.viewport);
    vi.spyOn(map.viewport, 'addEventListener').mockImplementation((type, listener, eventOptions) => {
      nativeAdd(type, listener, eventOptions);
      if (type === 'contextmenu') throw installationFailure;
    });
    const removeViewport = vi.spyOn(map.viewport, 'removeEventListener');
    const adapter = new TransformInteractionAdapter(
      map as unknown as OlMap,
      { atPixel: () => [] } as unknown as TransformHitTest,
      {} as FeatureBinding,
      {} as StyleCompiler,
      {} as LayerRenderPort
    );

    expect(() => adapter.open('transform-test', options, vi.fn())).toThrow(installationFailure);
    expect(map.interactions.getLength()).toBe(0);
    expect(map.getListeners('click') ?? []).toHaveLength(0);
    expect(map.getListeners('singleclick') ?? []).toHaveLength(0);
    expect(removeViewport).toHaveBeenCalledWith('contextmenu', expect.any(Function), true);
    expect(map.layers.getLength()).toBe(0);
  });

  it('emits clockwise quarter-turn rotation deltas in radians around the target center', () => {
    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-rotate-radians', options, (event) => received.push(event));
    handle.setTarget(polygonTarget());
    map.hitHandleKey = 'rotate';
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');

    input.handleEvent(pointerGestureEvent('pointerdown', [0, 5]));
    input.handleEvent(pointerGestureEvent('pointerdrag', [5, 0]));
    input.handleEvent(pointerGestureEvent('pointerup', [5, 0]));

    for (const type of ['operation-change', 'operation-end']) {
      const event = received.find((candidate) => (candidate as { type?: string }).type === type) as
        Readonly<{ delta: Readonly<{ type: string; angle: number; center: readonly number[] }> }> | undefined;
      expect(event?.delta).toMatchObject({ type: 'rotate', center: [0, 0] });
      expect(event?.delta.angle).toBeCloseTo(-Math.PI / 2);
    }
    handle.destroy();
  });

  it('keeps rectangle corner scaling proportional while Shift is pressed', () => {
    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-shift-scale', { ...options, keepRectangle: false }, (event) => received.push(event));
    handle.setTarget(rectangleTarget());
    map.hitHandleKey = 'scale-ne';
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');

    input.handleEvent(pointerGestureEvent('pointerdown', [2, 1]));
    input.handleEvent(pointerGestureEvent('pointerdrag', [4, 3], { shiftKey: true }));
    input.handleEvent(pointerGestureEvent('pointerup', [4, 3], { shiftKey: true }));

    expect(received.filter((event) => (event as { type?: string }).type !== 'bounds-change')).toEqual([
      expect.objectContaining({ type: 'operation-start', operation: 'scale' }),
      expect.objectContaining({ type: 'operation-change', operation: 'scale', delta: { type: 'scale', scaleX: 2, scaleY: 2, center: [0, 0] } }),
      expect.objectContaining({ type: 'operation-end', operation: 'scale', delta: { type: 'scale', scaleX: 2, scaleY: 2, center: [0, 0] } })
    ]);
    handle.destroy();
  });

  it.each([
    { keepRectangle: false, scaleX: 2, scaleY: 3 },
    { keepRectangle: true, scaleX: 3, scaleY: 3 }
  ])('applies rectangle corner aspect locking only when keepRectangle is $keepRectangle', ({ keepRectangle, scaleX, scaleY }) => {
    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open(`transform-rectangle-scale-${String(keepRectangle)}`, { ...options, keepRectangle }, (event) => received.push(event));
    handle.setTarget(rectangleTarget());
    map.hitHandleKey = 'scale-ne';
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');

    input.handleEvent(pointerGestureEvent('pointerdown', [2, 1]));
    input.handleEvent(pointerGestureEvent('pointerdrag', [4, 3]));
    input.handleEvent(pointerGestureEvent('pointerup', [4, 3]));

    expect(received).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'operation-change', operation: 'scale', delta: { type: 'scale', scaleX, scaleY, center: [0, 0] } }),
        expect.objectContaining({ type: 'operation-end', operation: 'scale', delta: { type: 'scale', scaleX, scaleY, center: [0, 0] } })
      ])
    );
    handle.destroy();
  });

  it('keeps corner scaling active while Alt is pressed', () => {
    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-alt-scale', { ...options, keepRectangle: false }, (event) => received.push(event));
    handle.setTarget(polygonTarget());
    map.hitHandleKey = 'scale-ne';
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');

    input.handleEvent(pointerGestureEvent('pointerdown', [2, 1], { altKey: true }));
    input.handleEvent(pointerGestureEvent('pointerdrag', [4, 3], { altKey: true }));
    input.handleEvent(pointerGestureEvent('pointerup', [4, 3], { altKey: true }));

    expect(received.filter((event) => (event as { type?: string }).type !== 'bounds-change')).toEqual([
      expect.objectContaining({ type: 'operation-start', operation: 'scale' }),
      expect.objectContaining({ type: 'operation-change', operation: 'scale', delta: { type: 'scale', scaleX: 2, scaleY: 3, center: [0, 0] } }),
      expect.objectContaining({ type: 'operation-end', operation: 'scale', delta: { type: 'scale', scaleX: 2, scaleY: 3, center: [0, 0] } })
    ]);
    handle.destroy();
  });

  it('coalesces browser pointerdrag events per animation frame and flushes pending input before pointerup', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    const requestFrame = vi.fn((callback: FrameRequestCallback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      return id;
    });
    const cancelFrame = vi.fn((id: number) => {
      frames.delete(id);
    });
    vi.stubGlobal('requestAnimationFrame', requestFrame);
    vi.stubGlobal('cancelAnimationFrame', cancelFrame);

    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-coalesced-drag', { ...options, keepRectangle: false }, (event) => received.push(event));
    try {
      handle.setTarget(polygonTarget());
      map.hitHandleKey = 'scale-ne';
      const input = map.interactions.item(0);
      if (input === null) throw new Error('Transform interaction was not installed.');

      input.handleEvent(pointerGestureEvent('pointerdown', [2, 1]));
      for (let index = 1; index <= 100; index += 1) input.handleEvent(pointerGestureEvent('pointerdrag', [index, 1]));
      expect(requestFrame).toHaveBeenCalledOnce();
      expect(received.filter((event) => (event as { type?: string }).type === 'operation-change')).toHaveLength(0);

      const firstFrame = frames.get(1);
      if (firstFrame === undefined) throw new Error('Missing coalesced animation frame');
      frames.delete(1);
      firstFrame(16);
      expect(received).toContainEqual(expect.objectContaining({ type: 'operation-change', delta: { type: 'scale', scaleX: 50, scaleY: 1, center: [0, 0] } }));

      input.handleEvent(pointerGestureEvent('pointerdrag', [102, 2]));
      input.handleEvent(pointerGestureEvent('pointerup', [103, 3]));
      expect(received.slice(-2)).toEqual([
        expect.objectContaining({ type: 'operation-change', delta: { type: 'scale', scaleX: 51, scaleY: 2, center: [0, 0] } }),
        expect.objectContaining({ type: 'operation-end', delta: { type: 'scale', scaleX: 51.5, scaleY: 3, center: [0, 0] } })
      ]);

      input.handleEvent(pointerGestureEvent('pointerdown', [2, 1]));
      input.handleEvent(pointerGestureEvent('pointerdrag', [4, 2]));
      const destroyedFrame = frames.get(3);
      if (destroyedFrame === undefined) throw new Error('Missing destroy animation frame');
      const beforeDestroy = received.length;
      handle.destroy();
      destroyedFrame(32);
      expect(received).toHaveLength(beforeDestroy);
      expect(cancelFrame).toHaveBeenCalledTimes(2);
    } finally {
      handle.destroy();
      vi.unstubAllGlobals();
    }
  });

  it('maps an OL pointerup that wraps native pointercancel to operation-cancel and discards the pending frame', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    const requestFrame = vi.fn((callback: FrameRequestCallback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      return id;
    });
    const cancelFrame = vi.fn((id: number) => frames.delete(id));
    vi.stubGlobal('requestAnimationFrame', requestFrame);
    vi.stubGlobal('cancelAnimationFrame', cancelFrame);

    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-pointer-cancel', { ...options, keepRectangle: false }, (event) => received.push(event));
    try {
      handle.setTarget(polygonTarget());
      map.hitHandleKey = 'scale-ne';
      const input = map.interactions.item(0);
      if (input === null) throw new Error('Transform interaction was not installed.');

      input.handleEvent(pointerGestureEvent('pointerdown', [2, 1]));
      input.handleEvent(pointerGestureEvent('pointerdrag', [4, 3]));
      const lateFrame = frames.get(1);
      if (lateFrame === undefined) throw new Error('Missing cancelled animation frame');
      input.handleEvent(pointerGestureEvent('pointerup', [5, 4], { nativeType: 'pointercancel' }));

      expect(received.filter((event) => (event as { type?: string }).type !== 'bounds-change')).toEqual([
        expect.objectContaining({ type: 'operation-start', operation: 'scale' }),
        expect.objectContaining({ type: 'operation-cancel', operation: 'scale', delta: { type: 'scale', scaleX: 1, scaleY: 1, center: [0, 0] } })
      ]);
      expect(cancelFrame).toHaveBeenCalledWith(1);
      const afterCancel = received.length;
      lateFrame(16);
      expect(received).toHaveLength(afterCancel);

      input.handleEvent(pointerGestureEvent('pointerdown', [2, 1]));
      input.handleEvent(pointerGestureEvent('pointerup', [4, 3]));
      expect(received).toContainEqual(expect.objectContaining({ type: 'operation-end', operation: 'scale' }));
    } finally {
      handle.destroy();
      vi.unstubAllGlobals();
    }
  });

  it.each([1, -1, 50, -50])('keeps Transform math canonical and renders one handle set in wrapped world %s', (world) => {
    const map = new MapHarness();
    map.view.setCenter([world * 360, 0]);
    const binding = {
      wrapsX: vi.fn(() => true),
      suppressProjection: vi.fn(() => ({ release: vi.fn() }))
    } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open(`transform-world-${world}`, { ...options, keepRectangle: false }, (event) => received.push(event));
    handle.setTarget(polygonTarget());
    const handleLayer = map.layers.item(0) as VectorLayer<VectorSource<Feature<Geometry>>>;
    expect(handleLayer.getSource()?.getWrapX()).toBe(false);
    map.hitHandleKey = 'scale-ne';
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');
    const offset = world * 360;

    input.handleEvent(pointerGestureEvent('pointerdown', [offset + 2, 1]));
    input.handleEvent(pointerGestureEvent('pointerdrag', [offset + 4, 3]));
    input.handleEvent(pointerGestureEvent('pointerup', [offset + 4, 3]));

    expect(received).toContainEqual(expect.objectContaining({ type: 'operation-end', delta: { type: 'scale', scaleX: 2, scaleY: 3, center: [0, 0] } }));
    handle.destroy();
  });

  it.each([1, -1, 50, -50])('preserves authoritative selection geometry while placing a distant-tail target in wrapped world %s', (world) => {
    const map = new MapHarness();
    map.view.setCenter([world * 360, 0]);
    const binding = {
      wrapsX: vi.fn(() => true),
      suppressProjection: vi.fn(() => ({ release: vi.fn() }))
    } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open(`transform-selection-world-${world}`, options, vi.fn());
    const frameRing = [
      [-10, -5],
      [-10, 5],
      [10, 5],
      [10, -5],
      [-10, -5]
    ] as const;
    handle.setTarget({
      ...polygonTarget(),
      elementId: 'callout',
      type: 'callout',
      geometry: {
        type: 'polygon',
        coordinates: [[frameRing[0], frameRing[1], frameRing[2], [-10_000, -10_000], frameRing[3], frameRing[4]]],
        label: { coordinate: [0, 0], text: 'wrapped callout' }
      },
      selectionGeometry: { type: 'polygon', coordinates: [frameRing] },
      controlPoints: [],
      canRotate: false,
      canScale: false,
      canStretch: false
    });

    const offset = world * 360;
    const preview = transformHandleFeature(map, 'feature');
    expect(preview.getGeometry()?.getExtent()[0]).toBe(-10_000 + offset);
    const bbox = transformSource(map)
      .getFeatures()
      .find((feature) => feature.get(handleMetadata) === undefined);
    if (bbox === undefined) throw new Error('Transform selection bbox was not found.');
    expect(geometryCenterX(bbox)).toBeCloseTo(offset);
    const bboxExtent = bbox.getGeometry()?.getExtent();
    if (bboxExtent === undefined) throw new Error('Transform selection bbox geometry was not found.');
    expect(bboxExtent[2] - bboxExtent[0]).toBeLessThan(100);
    handle.destroy();
  });

  it('emits structural edit requests only for Alt clicks on insertion or removable control anchors', () => {
    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-structural-edit', options, (event) => received.push(event));
    const target = structuralEditTarget();
    handle.setTarget(target);
    const insertion = target.editAnchors.find((anchor) => anchor.kind === 'insertion');
    const removable = target.editAnchors.find((anchor) => anchor.kind === 'control' && anchor.removable);
    if (insertion?.kind !== 'insertion' || removable?.kind !== 'control') throw new Error('Transform structural edit anchors were not created.');
    const click = (coordinate: readonly [number, number], altKey: boolean): void => {
      const originalEvent = Object.assign(new Event('pointerdown'), { altKey });
      map.dispatchEvent(mapPointerEvent('click', coordinate, originalEvent, coordinate));
      map.dispatchEvent(mapPointerEvent('singleclick', coordinate, originalEvent, coordinate));
    };

    map.hitHandleKey = 'insertion-0';
    click(insertion.coordinate as readonly [number, number], false);
    expect(structuralEvents(received)).toEqual([]);

    click(insertion.coordinate as readonly [number, number], true);
    expect(structuralEvents(received)).toEqual([{ type: 'edit-insert', anchor: insertion }]);

    map.hitHandleKey = `vertex-${removable.index}`;
    click(removable.coordinate as readonly [number, number], false);
    expect(structuralEvents(received)).toEqual([{ type: 'edit-insert', anchor: insertion }]);

    click(removable.coordinate as readonly [number, number], true);
    expect(structuralEvents(received)).toEqual([
      { type: 'edit-insert', anchor: insertion },
      { type: 'edit-remove', anchor: removable }
    ]);
    handle.destroy();
  });

  it('同步切换 Transform Edit 锚点 hover/active 反馈，并在离开、取消、结构编辑和生命周期结束时清空', () => {
    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-edit-anchor-feedback', options, (event) => received.push(event));
    const target = structuralEditTarget();
    const control = target.editAnchors.find((anchor) => anchor.kind === 'control' && anchor.removable);
    const insertion = target.editAnchors.find((anchor) => anchor.kind === 'insertion');
    if (control?.kind !== 'control' || insertion?.kind !== 'insertion') throw new Error('Transform Edit feedback anchors were not created.');
    handle.setTarget(target);
    const source = transformSource(map);
    const expectInsertionBeforeControl = (): void => {
      const features = source.getFeatures();
      expect(editInsertionAnchorPointStyle.getImage()).toBeNull();
      expect(editControlAnchorPointStyle.getImage()).toBeNull();
      expect(editInsertionAnchorPointStyle.getRenderer()).toBeTypeOf('function');
      expect(editControlAnchorPointStyle.getRenderer()).toBeTypeOf('function');
      const insertionIndex = features.findIndex((feature) => feature.getStyle() === editInsertionAnchorPointStyle);
      const controlIndex = features.findIndex((feature) => feature.getStyle() === editControlAnchorPointStyle);
      expect(insertionIndex).toBeGreaterThanOrEqual(0);
      expect(controlIndex).toBeGreaterThanOrEqual(0);
      expect(insertionIndex).toBeLessThan(controlIndex);
    };
    expectInsertionBeforeControl();
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');
    const move = (coordinate: readonly [number, number]): void => {
      input.handleEvent(pointerGestureEvent('pointermove', coordinate));
    };
    const structuralClick = (coordinate: readonly [number, number]): void => {
      const originalEvent = Object.assign(new Event('pointerdown'), { altKey: true });
      map.dispatchEvent(mapPointerEvent('click', coordinate, originalEvent, coordinate));
      map.dispatchEvent(mapPointerEvent('singleclick', coordinate, originalEvent, coordinate));
    };

    move(control.coordinate as readonly [number, number]);
    const feedback = editAnchorFeedbackFeature(map);
    expect(feedback.getGeometry()).toBeInstanceOf(Point);
    expect(feedback.getStyle()).toBe(editControlAnchorHoverStyle);
    expect(feedback.get(handleMetadata)).toBeUndefined();

    handle.setTarget(target);
    expect(feedback.getGeometry()).toBeUndefined();
    move(control.coordinate as readonly [number, number]);
    expect(feedback.getGeometry()).toBeInstanceOf(Point);
    expect(feedback.getStyle()).toBe(editControlAnchorHoverStyle);
    expect(
      received.filter(
        (event): event is { type: string; key?: string } =>
          event !== null && typeof event === 'object' && 'type' in event && (event as { type?: unknown }).type === 'enter-handle'
      )
    ).toHaveLength(2);

    input.handleEvent(pointerGestureEvent('pointerdown', control.coordinate as readonly [number, number]));
    expect(feedback.getStyle()).toBe(editControlAnchorActiveStyle);
    input.handleEvent(pointerGestureEvent('pointerup', control.coordinate as readonly [number, number]));
    expect(feedback.getStyle()).toBe(editControlAnchorHoverStyle);
    expect(feedback.getGeometry()).toBeInstanceOf(Point);

    handle.setOperationActive(true, 'vertex');
    handle.setTarget({ ...target, controlPoints: [control.coordinate], editAnchors: [control] });
    handle.setTarget(target);
    handle.setOperationActive(false);
    expectInsertionBeforeControl();

    move([1_000, 1_000]);
    expect(feedback.getGeometry()).toBeUndefined();

    move(insertion.coordinate as readonly [number, number]);
    expect(editAnchorFeedbackFeature(map)).toBe(feedback);
    expect(feedback.getStyle()).toBe(editInsertionAnchorHoverStyle);
    structuralClick(insertion.coordinate as readonly [number, number]);
    expect(structuralEvents(received)).toContainEqual({ type: 'edit-insert', anchor: insertion });
    expect(feedback.getGeometry()).toBeUndefined();

    move(control.coordinate as readonly [number, number]);
    structuralClick(control.coordinate as readonly [number, number]);
    expect(structuralEvents(received)).toContainEqual({ type: 'edit-remove', anchor: control });
    expect(feedback.getGeometry()).toBeUndefined();

    move(control.coordinate as readonly [number, number]);
    input.handleEvent(pointerGestureEvent('pointerdown', control.coordinate as readonly [number, number]));
    expect(feedback.getStyle()).toBe(editControlAnchorActiveStyle);
    input.handleEvent(pointerGestureEvent('pointerup', control.coordinate as readonly [number, number], { nativeType: 'pointercancel' }));
    expect(feedback.getGeometry()).toBeUndefined();

    move(control.coordinate as readonly [number, number]);
    handle.setTarget(polygonTarget());
    expect(source.getFeatures()).not.toContain(feedback);
    expect(feedback.getGeometry()).toBeUndefined();
    expect(feedback.getStyle()).toBeUndefined();

    handle.setTarget(target);
    move(control.coordinate as readonly [number, number]);
    const clearedFeedback = editAnchorFeedbackFeature(map);
    handle.clearTarget();
    expect(source.getFeatures()).toEqual([]);
    expect(clearedFeedback.getGeometry()).toBeUndefined();
    expect(clearedFeedback.getStyle()).toBeUndefined();

    handle.setTarget(target);
    move(control.coordinate as readonly [number, number]);
    const destroyedFeedback = editAnchorFeedbackFeature(map);
    handle.destroy();
    expect(map.layers.getLength()).toBe(0);
    expect(source.getFeatures()).toEqual([]);
    expect(destroyedFeedback.getGeometry()).toBeUndefined();
    expect(destroyedFeedback.getStyle()).toBeUndefined();
  });

  it('filters overlapping Transform Edit anchors before nearest-hit selection', () => {
    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-overlapping-edit-anchors', options, (event) => received.push(event));
    const base = smallEditTarget();
    handle.setTarget({
      ...base,
      editAnchors: [
        { kind: 'control', index: 0, coordinate: [0, 0], role: 'start', removable: false },
        { kind: 'insertion', index: 1, coordinate: [2, 0] }
      ]
    });
    const clickSource = Object.assign(new Event('pointerdown'), { altKey: true });
    map.dispatchEvent(mapPointerEvent('click', [0.5, 0], clickSource, [0.5, 0]));
    map.dispatchEvent(mapPointerEvent('singleclick', [0.5, 0], clickSource, [0.5, 0]));
    expect(structuralEvents(received)).toEqual([{ type: 'edit-insert', anchor: { kind: 'insertion', index: 1, coordinate: [2, 0] } }]);

    handle.setTarget({
      ...base,
      editAnchors: [
        { kind: 'insertion', index: 0, coordinate: [0, 0] },
        { kind: 'control', index: 1, coordinate: [2, 0], role: 'end', removable: true }
      ]
    });
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');
    input.handleEvent(pointerGestureEvent('pointerdown', [0.5, 0]));
    expect(received).toContainEqual(expect.objectContaining({ type: 'operation-start', operation: 'vertex', anchor: expect.objectContaining({ index: 1 }) }));
    input.handleEvent(pointerGestureEvent('pointerup', [0.5, 0], { button: -1 }));
    handle.destroy();
  });

  it.each([50, -50])('hits a 50k MultiPoint vertex batch with canonical deltas in wrapped world %s', (world) => {
    const map = new MapHarness();
    map.view.setCenter([world * 360, 0]);
    const binding = {
      wrapsX: vi.fn(() => true),
      suppressProjection: vi.fn(() => ({ release: vi.fn() }))
    } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open(`transform-vertex-batch-world-${world}`, options, (event) => received.push(event));
    const target = largeEditTarget(50_000);
    handle.setTarget(target);
    const source = transformSource(map);
    const batch = source.getFeatures().find((feature) => feature.get('ol-engine-transform-vertex-batch') === true);
    const geometry = batch?.getGeometry();
    if (!(geometry instanceof MultiPoint)) throw new Error('Transform vertex batch was not created as MultiPoint.');
    const selectedIndex = 23_456;
    const selected = target.controlPoints[selectedIndex];
    const offset = world * 360;
    const presented: [number, number] = [selected[0] + offset, selected[1]];
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');

    expect(source.getFeatures()).toHaveLength(2);
    expect(geometry.getCoordinates()).toHaveLength(50_000);
    expect(geometry.getCoordinates()[selectedIndex]).toEqual(presented);
    input.handleEvent(pointerGestureEvent('pointerdown', presented));
    input.handleEvent(pointerGestureEvent('pointerup', [presented[0] + 0.5, presented[1] + 0.5]));

    expect(received).toContainEqual(
      expect.objectContaining({ type: 'operation-start', operation: 'vertex', delta: { type: 'vertex', index: selectedIndex, coordinate: selected } })
    );
    expect(received).toContainEqual(
      expect.objectContaining({
        type: 'operation-end',
        operation: 'vertex',
        delta: { type: 'vertex', index: selectedIndex, coordinate: [selected[0] + 0.5, selected[1] + 0.5] }
      })
    );
    handle.destroy();
    expect(batch?.getGeometry()).toBeUndefined();
  });

  it('streams a 50k Transform geometry into world 50 without a redundant full presentation copy', () => {
    const map = new MapHarness();
    map.view.setCenter([50 * 360, 0]);
    const binding = {
      wrapsX: vi.fn(() => true),
      suppressProjection: vi.fn(() => ({ release: vi.fn() }))
    } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-large-geometry-world-50', options, vi.fn());
    const target = largeTransformTarget(50_000);
    const nativeMap = Array.prototype.map;
    let fullCoordinateMaps = 0;
    const mapSpy = vi.spyOn(Array.prototype, 'map').mockImplementation(function (
      this: unknown[],
      callback: (value: unknown, index: number, values: unknown[]) => unknown,
      thisArg?: unknown
    ): unknown[] {
      if (this.length === 50_000) fullCoordinateMaps += 1;
      return nativeMap.call(this, callback, thisArg);
    } as never);
    const startedAt = performance.now();
    try {
      handle.setTarget(target);
    } finally {
      mapSpy.mockRestore();
    }
    const elapsedMs = performance.now() - startedAt;
    const preview = transformHandleFeature(map, 'feature').getGeometry();
    if (!(preview instanceof LineString) || target.geometry.type !== 'polyline') throw new Error('Transform large preview was not created as a LineString.');
    const coordinates = preview.getCoordinates();

    expect(fullCoordinateMaps).toBe(1);
    expect(coordinates[0]).toEqual([target.geometry.coordinates[0][0] + 50 * 360, target.geometry.coordinates[0][1]]);
    expect(coordinates.at(-1)).toEqual([target.geometry.coordinates.at(-1)?.[0] + 50 * 360, target.geometry.coordinates.at(-1)?.[1]]);
    expect(elapsedMs).toBeLessThan(1_000);
    handle.destroy();
  });

  it.each([50, -50])('repositions an idle wrapped target when the view moves to world %s and releases the center listener', (world) => {
    const map = new MapHarness();
    const initialCenterListeners = map.view.getListeners('change:center')?.length ?? 0;
    const binding = {
      wrapsX: vi.fn(() => true),
      suppressProjection: vi.fn(() => ({ release: vi.fn() }))
    } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open(`transform-view-world-${world}`, options, vi.fn());
    handle.setTarget(polygonTarget());
    const source = transformSource(map);
    const preview = transformHandleFeature(map, 'feature');
    const featureCount = source.getFeatures().length;

    map.view.setCenter([world * 360, 0]);

    expect(transformHandleFeature(map, 'feature')).toBe(preview);
    expect(geometryCenterX(preview)).toBe(world * 360);
    expect(source.getFeatures()).toHaveLength(featureCount);
    handle.destroy();
    expect(map.view.getListeners('change:center')?.length ?? 0).toBe(initialCenterListeners);
  });

  it('freezes the selected world during a drag and applies a pending world change after pointerup', () => {
    const map = new MapHarness();
    const binding = {
      wrapsX: vi.fn(() => true),
      suppressProjection: vi.fn(() => ({ release: vi.fn() }))
    } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-view-during-drag', { ...options, keepRectangle: false }, (event) => received.push(event));
    handle.setTarget(polygonTarget());
    const preview = transformHandleFeature(map, 'feature');
    map.hitHandleKey = 'scale-ne';
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');

    input.handleEvent(pointerGestureEvent('pointerdown', [2, 1]));
    map.view.setCenter([50 * 360, 0]);
    expect(geometryCenterX(preview)).toBe(0);

    input.handleEvent(pointerGestureEvent('pointerdrag', [50 * 360 + 4, 3]));
    input.handleEvent(pointerGestureEvent('pointerup', [50 * 360 + 4, 3]));

    expect(received).toContainEqual(expect.objectContaining({ type: 'operation-end', delta: { type: 'scale', scaleX: 2, scaleY: 3, center: [0, 0] } }));
    expect(geometryCenterX(preview)).toBe(50 * 360);
    handle.destroy();
  });

  it.each(([1, -1, 50, -50] as const).flatMap((world) => (['translate', 'vertex', 'scale'] as const).map((operation) => ({ world, operation }))))(
    'normalizes real $operation pointer coordinates back to the frozen drag world after moving to wrapped world $world',
    ({ world, operation }) => {
      const map = new MapHarness();
      const binding = {
        wrapsX: vi.fn(() => true),
        suppressProjection: vi.fn(() => ({ release: vi.fn() }))
      } as unknown as FeatureBinding;
      const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
      const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
      const received: unknown[] = [];
      const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
      const handle = adapter.open(`transform-drag-world-${world}-${operation}`, { ...options, keepRectangle: false }, (event) => received.push(event));
      const target = operation === 'vertex' ? smallEditTarget() : polygonTarget();
      handle.setTarget(target);
      map.hitHandleKey = operation === 'translate' ? 'feature' : operation === 'vertex' ? 'vertex-0' : 'scale-ne';
      const input = map.interactions.item(0);
      if (input === null) throw new Error('Transform interaction was not installed.');
      const start: readonly [number, number] = operation === 'translate' ? [0, 0] : operation === 'vertex' ? [-10, -5] : [2, 1];
      const current: readonly [number, number] = operation === 'translate' ? [2, 3] : operation === 'vertex' ? [-9, -4] : [4, 3];
      const offset = world * 360;

      input.handleEvent(pointerGestureEvent('pointerdown', start));
      map.view.setCenter([offset, 0]);
      input.handleEvent(pointerGestureEvent('pointerdrag', [current[0] + offset, current[1]]));
      input.handleEvent(pointerGestureEvent('pointerup', [current[0] + offset, current[1]]));

      const expectedDelta =
        operation === 'translate'
          ? { type: 'translate', x: 2, y: 3 }
          : operation === 'vertex'
            ? { type: 'vertex', index: 0, coordinate: [-9, -4] }
            : { type: 'scale', scaleX: 2, scaleY: 3, center: [0, 0] };
      expect(received).toContainEqual(expect.objectContaining({ type: 'operation-change', operation, delta: expectedDelta, coordinate: current }));
      expect(received).toContainEqual(expect.objectContaining({ type: 'operation-end', operation, delta: expectedDelta, coordinate: current }));
      handle.destroy();
    }
  );

  it.each([50, -50])('uses EPSG:4326 user coordinates for wrapped placement and internal EPSG:3857 coordinates for 50k vertex hits in world %s', (world) => {
    setUserProjection('EPSG:4326');
    let handle: ReturnType<TransformInteractionAdapter['open']> | undefined;
    try {
      const map = new MapHarness({ projection: 'EPSG:3857', center: [world * 360, 0], resolution: 1 });
      const binding = {
        wrapsX: vi.fn(() => true),
        suppressProjection: vi.fn(() => ({ release: vi.fn() }))
      } as unknown as FeatureBinding;
      const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
      const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
      const received: unknown[] = [];
      const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
      handle = adapter.open(`transform-user-projection-world-${world}`, options, (event) => received.push(event));
      const target = largeGeographicEditTarget(50_000);
      handle.setTarget(target);
      const source = transformSource(map);
      const batch = source.getFeatures().find((feature) => feature.get('ol-engine-transform-vertex-batch') === true);
      const geometry = batch?.getGeometry();
      if (!(geometry instanceof MultiPoint)) throw new Error('Transform user-projection vertex batch was not created.');
      const selectedIndex = 23_456;
      const selected = target.controlPoints[selectedIndex];
      const presented: [number, number] = [selected[0] + world * 360, selected[1]];
      const input = map.interactions.item(0);
      if (input === null) throw new Error('Transform interaction was not installed.');

      expect(source.getFeatures()).toHaveLength(2);
      expect(geometry.getCoordinates()[selectedIndex]).toEqual(presented);
      input.handleEvent(pointerGestureEvent('pointerdown', presented));
      input.handleEvent(pointerGestureEvent('pointerup', [presented[0] + 0.00001, presented[1] + 0.00001]));

      const startEvent = received.find((event) => (event as { type?: string }).type === 'operation-start') as
        Readonly<{ delta: Readonly<{ type: string; index: number; coordinate: readonly number[] }> }> | undefined;
      const endEvent = received.find((event) => (event as { type?: string }).type === 'operation-end') as
        Readonly<{ delta: Readonly<{ type: string; index: number; coordinate: readonly number[] }> }> | undefined;
      expect(startEvent?.delta).toMatchObject({ type: 'vertex', index: selectedIndex });
      expect(startEvent?.delta.coordinate[0]).toBeCloseTo(selected[0], 8);
      expect(startEvent?.delta.coordinate[1]).toBeCloseTo(selected[1], 8);
      expect(endEvent?.delta).toMatchObject({ type: 'vertex', index: selectedIndex });
      expect(endEvent?.delta.coordinate[0]).toBeCloseTo(selected[0] + 0.00001, 8);
      expect(endEvent?.delta.coordinate[1]).toBeCloseTo(selected[1] + 0.00001, 8);
    } finally {
      handle?.destroy();
      clearUserProjection();
    }
  });

  it.each([
    { source: 'explicit trigger position', explicit: true },
    { source: 'latest map pointer', explicit: false }
  ])('places the copy preview center at the current pointer from the $source and keeps it under the pointer', ({ explicit }) => {
    const map = new MapHarness();
    const binding = { suppressProjection: vi.fn(() => ({ release: vi.fn() })) } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-copy-pointer-center', options, (event) => received.push(event));
    handle.setTarget(polygonTarget());
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');
    const previewGeometry = {
      type: 'polygon' as const,
      coordinates: [
        [
          [2, 17],
          [2, 27],
          [22, 27],
          [22, 17],
          [2, 17]
        ]
      ],
      label: { coordinate: [12, 22] as const, text: 'copy label', visualScale: 2 }
    };

    input.handleEvent(pointerGestureEvent('pointermove', explicit ? [5, 6] : [30, 40]));
    if (explicit) handle.startCopyPreview({ geometry: previewGeometry, style: {} }, [30, 40]);
    else handle.startCopyPreview({ geometry: previewGeometry, style: {} });
    const copy = transformSource(map)
      .getFeatures()
      .find((feature) => feature.get('ol-engine-transform-copy') === true);
    if (copy === undefined) throw new Error('Transform copy preview was not created.');

    expect(geometryCenter(copy)).toEqual([30, 40]);
    expect(copy.getGeometry()).toBeInstanceOf(PresentedPolygonGeometry);
    expect((copy.getGeometry() as PresentedPolygonGeometry).getPresentationLabel()).toEqual({ coordinate: [30, 40], text: 'copy label', visualScale: 2 });
    input.handleEvent(pointerGestureEvent('pointermove', [50, 25]));
    expect(geometryCenter(copy)).toEqual([50, 25]);
    input.handleEvent(pointerGestureEvent('pointerdown', [50, 25]));
    expect(received).toContainEqual({ type: 'copy-preview-confirm', delta: { x: 38, y: 3 } });
    handle.destroy();
  });

  it('moves an active copy preview with the selected world without changing its user delta', () => {
    const map = new MapHarness();
    const binding = {
      wrapsX: vi.fn(() => true),
      suppressProjection: vi.fn(() => ({ release: vi.fn() }))
    } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const received: unknown[] = [];
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-copy-view-world', options, (event) => received.push(event));
    const target = polygonTarget();
    handle.setTarget(target);
    handle.startCopyPreview({ geometry: target.geometry, style: target.style });
    const copy = transformSource(map)
      .getFeatures()
      .find((feature) => feature.get('ol-engine-transform-copy') === true);
    if (copy === undefined) throw new Error('Transform copy preview was not created.');
    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');

    map.view.setCenter([50 * 360, 0]);
    expect(geometryCenterX(copy)).toBe(50 * 360);
    input.handleEvent(pointerGestureEvent('pointermove', [50 * 360 + 5, 0]));
    expect(geometryCenterX(copy)).toBe(50 * 360 + 5);
    input.handleEvent(pointerGestureEvent('pointerdown', [50 * 360 + 5, 0]));

    expect(received).toContainEqual({ type: 'copy-preview-confirm', delta: { x: 5, y: 0 } });
    handle.destroy();
  });

  it('keeps a composite flag copy preview and its label synchronized while preserving child identities', () => {
    const map = new MapHarness();
    const binding = {
      wrapsX: vi.fn(() => true),
      suppressProjection: vi.fn(() => ({ release: vi.fn() }))
    } as unknown as FeatureBinding;
    const styles = { compile: vi.fn(() => new Style()) } as unknown as StyleCompiler;
    const render = { registerTarget: vi.fn(() => ({ destroy: vi.fn() })) } as unknown as LayerRenderPort;
    const adapter = new TransformInteractionAdapter(map as unknown as OlMap, { atPixel: () => [] } as unknown as TransformHitTest, binding, styles, render);
    const handle = adapter.open('transform-copy-flag', options, vi.fn());
    handle.setTarget(polygonTarget());
    handle.startCopyPreview(
      {
        geometry: {
          type: 'geometry-collection',
          children: [
            {
              type: 'polygon',
              coordinates: [
                [
                  [0, -80],
                  [48, -80],
                  [48, -40],
                  [0, -40],
                  [0, -80]
                ]
              ]
            },
            {
              type: 'polyline',
              coordinates: [
                [0, 0],
                [0, -80]
              ]
            }
          ],
          label: { coordinate: [24, -60], text: '旗帜', visualScale: 1.5 }
        },
        style: {}
      },
      [100, 50]
    );
    const copy = transformSource(map)
      .getFeatures()
      .find((feature) => feature.get('ol-engine-transform-copy') === true);
    const collection = copy?.getGeometry();
    if (!(collection instanceof PresentedGeometryCollection)) throw new Error('Transform flag copy preview was not created');
    const children = collection.getPresentationChildren();

    expect(geometryCenter(copy)).toEqual([100, 50]);
    expect(children[0]).toBeInstanceOf(Polygon);
    expect(children[1]).toBeInstanceOf(LineString);
    expect(collection.getPresentationLabel()).toEqual({ coordinate: [100, 30], text: '旗帜', visualScale: 1.5 });

    const input = map.interactions.item(0);
    if (input === null) throw new Error('Transform interaction was not installed.');
    input.handleEvent(pointerGestureEvent('pointermove', [120, 70]));

    expect(copy?.getGeometry()).toBe(collection);
    expect(collection.getPresentationChildren()[0]).toBe(children[0]);
    expect(collection.getPresentationChildren()[1]).toBe(children[1]);
    expect(geometryCenter(copy)).toEqual([120, 70]);
    expect(collection.getPresentationLabel()).toEqual({ coordinate: [120, 50], text: '旗帜', visualScale: 1.5 });
    handle.destroy();
  });
});

function mapPointerEvent(
  type: 'click' | 'singleclick',
  pixel: readonly [number, number],
  originalEvent: Event,
  coordinate?: readonly [number, number]
): BaseEvent {
  return Object.assign(new BaseEvent(type), { pixel, ...(coordinate === undefined ? {} : { coordinate }), originalEvent });
}

function pointerGestureEvent(
  type: 'pointerdown' | 'pointerdrag' | 'pointermove' | 'pointerup',
  coordinate: readonly [number, number],
  modifiers: Readonly<{ shiftKey?: boolean; altKey?: boolean; nativeType?: 'pointercancel' }> = {}
): BaseEvent {
  return Object.assign(new BaseEvent(type), {
    coordinate,
    pixel: coordinate,
    originalEvent: {
      type: modifiers.nativeType ?? type,
      button: 0,
      isPrimary: true,
      shiftKey: modifiers.shiftKey === true,
      altKey: modifiers.altKey === true,
      preventDefault: vi.fn()
    }
  });
}

function transformSource(map: MapHarness): VectorSource<Feature<Geometry>> {
  const layer = map.layers.item(0) as VectorLayer<VectorSource<Feature<Geometry>>>;
  const source = layer.getSource();
  if (source === null) throw new Error('Transform handle source was not installed.');
  return source;
}

function transformHandleFeature(map: MapHarness, key: string): Feature<Geometry> {
  const feature = transformSource(map)
    .getFeatures()
    .find((candidate) => (candidate.get(handleMetadata) as Readonly<{ key?: string }> | undefined)?.key === key);
  if (feature === undefined) throw new Error(`Transform handle ${key} was not found.`);
  return feature;
}

function editAnchorFeedbackFeature(map: MapHarness): Feature<Geometry> {
  const feedbackStyles = [editControlAnchorHoverStyle, editInsertionAnchorHoverStyle, editControlAnchorActiveStyle];
  const feedback = transformSource(map)
    .getFeatures()
    .find((feature) => feedbackStyles.includes(feature.getStyle() as Style));
  if (feedback === undefined) throw new Error('Transform Edit anchor feedback feature was not found.');
  return feedback;
}

function geometryCenterX(feature: Feature<Geometry>): number {
  return geometryCenter(feature)[0];
}

function geometryCenter(feature: Feature<Geometry>): readonly [number, number] {
  const extent = feature.getGeometry()?.getExtent();
  if (extent === undefined) throw new Error('Transform feature geometry was not found.');
  return [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2];
}

function polygonTarget(): TransformInteractionTarget {
  const ring = [
    [-10, -5],
    [-10, 5],
    [10, 5],
    [10, -5],
    [-10, -5]
  ] as const;
  const controlPoints = ring.slice(0, -1);
  return {
    elementId: 'polygon',
    type: 'polygon',
    layerId: 'default',
    geometry: { type: 'polygon', coordinates: [ring] },
    style: {},
    mode: 'transform',
    controlPoints,
    editAnchors: [],
    canTranslate: true,
    canRotate: true,
    canScale: true,
    canStretch: true,
    canEditVertices: false
  };
}

function rectangleTarget(): TransformInteractionTarget {
  const ring = [
    [-2, -1],
    [-2, 1],
    [2, 1],
    [2, -1],
    [-2, -1]
  ] as const;
  return {
    elementId: 'rectangle',
    type: 'rectangle',
    layerId: 'default',
    geometry: { type: 'polygon', coordinates: [ring] },
    style: {},
    mode: 'transform',
    controlPoints: [ring[0], ring[2]],
    editAnchors: [],
    canTranslate: true,
    canRotate: false,
    canScale: true,
    canStretch: true,
    canEditVertices: false
  };
}

function largeEditTarget(length: number): TransformInteractionTarget {
  const base = polygonTarget();
  const controlPoints = Object.freeze(
    Array.from({ length }, (_, index): readonly [number, number] => {
      if (index === 0) return Object.freeze([0, 0]);
      return Object.freeze([(index % 300) - 150, Math.floor(index / 300) * 10 + 1]);
    })
  );
  return {
    ...base,
    mode: 'edit',
    controlPoints,
    editAnchors: controlAnchors(controlPoints),
    canTranslate: false,
    canRotate: false,
    canScale: false,
    canStretch: false,
    canEditVertices: true
  };
}

function largeTransformTarget(length: number): TransformInteractionTarget {
  const coordinates = Object.freeze(
    Array.from({ length }, (_, index): readonly [number, number] => Object.freeze([(index % 1_000) * 0.01 - 5, Math.floor(index / 1_000) * 0.01]))
  );
  return {
    elementId: 'large-transform',
    type: 'polyline',
    layerId: 'default',
    geometry: { type: 'polyline', coordinates },
    style: {},
    mode: 'transform',
    controlPoints: Object.freeze([]),
    editAnchors: Object.freeze([]),
    canTranslate: true,
    canRotate: false,
    canScale: false,
    canStretch: false,
    canEditVertices: false
  };
}

function smallEditTarget(): TransformInteractionTarget {
  const target = polygonTarget();
  return {
    ...target,
    mode: 'edit',
    editAnchors: controlAnchors(target.controlPoints),
    canTranslate: false,
    canRotate: false,
    canScale: false,
    canStretch: false,
    canEditVertices: true
  };
}

function largeGeographicEditTarget(length: number): TransformInteractionTarget {
  const target = smallEditTarget();
  const controlPoints = Object.freeze(
    Array.from({ length }, (_, index): readonly [number, number] =>
      Object.freeze([(index % 1_000) * 0.0001 - 0.05, Math.floor(index / 1_000) * 0.0001 - 0.0025])
    )
  );
  return { ...target, controlPoints, editAnchors: controlAnchors(controlPoints) };
}

function structuralEditTarget(): TransformInteractionTarget {
  const target = smallEditTarget();
  const insertion = Object.freeze({ kind: 'insertion' as const, index: 1, coordinate: Object.freeze([-10, 0] as const) });
  return { ...target, editAnchors: Object.freeze([...target.editAnchors, insertion]) };
}

function controlAnchors(controlPoints: TransformInteractionTarget['controlPoints']): TransformInteractionTarget['editAnchors'] {
  return Object.freeze(
    controlPoints.map((coordinate, index) => Object.freeze({ kind: 'control' as const, index, coordinate, role: 'control', removable: true }))
  );
}

function structuralEvents(events: readonly unknown[]): readonly unknown[] {
  return events.filter((event) => {
    const type = (event as Readonly<{ type?: unknown }>).type;
    return type === 'edit-insert' || type === 'edit-remove';
  });
}
