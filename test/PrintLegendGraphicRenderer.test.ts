import Feature from 'ol/Feature.js';
import type Geometry from 'ol/geom/Geometry.js';
import ImageState from 'ol/ImageState.js';
import Icon from 'ol/style/Icon.js';
import { shared as iconImageCache } from 'ol/style/IconImageCache.js';
import type Style from 'ol/style/Style.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NativeRefRegistry } from '../src/adapters/openlayers/NativeRefRegistry.js';
import { PresentedGeometryCollection } from '../src/adapters/openlayers/PresentedGeometryCollection.js';
import { PresentedPolygonGeometry } from '../src/adapters/openlayers/PresentedPolygonGeometry.js';
import { PrintLegendGraphicRenderer } from '../src/adapters/openlayers/PrintLegendGraphicRenderer.js';
import { IsolatedCanvasIcon } from '../src/adapters/openlayers/style/IsolatedCanvasIcon.js';
import { StyleCompiler } from '../src/adapters/openlayers/style/StyleCompiler.js';
import { basicShapeDefinitions } from '../src/builtins/shapes/basic.js';
import { lineStyles } from '../src/builtins/styles/lineStyles.js';
import type { PrintLegendResult, PrintStructuredLegendSymbol } from '../src/core/print/types.js';
import { ShapeRegistry } from '../src/core/shape/ShapeRegistry.js';

const renderHarness = vi.hoisted(() => ({ draws: [] as Array<{ readonly feature: unknown; readonly style: unknown }> }));

vi.mock('ol/render.js', () => ({
  toContext: (context: { readonly canvas?: { markVisible?: () => void } }) => ({
    drawFeature: (feature: unknown, style: unknown) => {
      renderHarness.draws.push({ feature, style });
      context.canvas?.markVisible?.();
    }
  })
}));

class FakeCanvas {
  static readonly instances: FakeCanvas[] = [];

  readonly style: Record<string, string> = {};
  readonly context = new FakeCanvasContext(this);
  maximumWidth = 0;
  maximumHeight = 0;
  #width = 0;
  #height = 0;
  #visible = false;

  constructor() {
    FakeCanvas.instances.push(this);
  }

  get width(): number {
    return this.#width;
  }

  set width(value: number) {
    this.#width = value;
    this.maximumWidth = Math.max(this.maximumWidth, value);
    this.#visible = false;
  }

  get height(): number {
    return this.#height;
  }

  set height(value: number) {
    this.#height = value;
    this.maximumHeight = Math.max(this.maximumHeight, value);
    this.#visible = false;
  }

  getContext(kind: string): FakeCanvasContext | null {
    return kind === '2d' ? this.context : null;
  }

  markVisible(): void {
    this.#visible = true;
  }

  pixelData(): Uint8ClampedArray {
    const data = new Uint8ClampedArray(this.width * this.height * 4);
    if (!this.#visible || this.width === 0 || this.height === 0) return data;
    const left = Math.max(0, Math.floor(this.width / 2) - 8);
    const right = Math.min(this.width - 1, Math.ceil(this.width / 2) + 8);
    const top = Math.max(0, Math.floor(this.height / 2) - 4);
    const bottom = Math.min(this.height - 1, Math.ceil(this.height / 2) + 4);
    for (let y = top; y <= bottom; y += 1) {
      for (let x = left; x <= right; x += 1) data[(y * this.width + x) * 4 + 3] = 255;
    }
    return data;
  }
}

class FakeCanvasContext {
  readonly canvas: FakeCanvas;
  fillStyle: string | CanvasGradient | CanvasPattern = '';
  strokeStyle: string | CanvasGradient | CanvasPattern = '';
  globalCompositeOperation: GlobalCompositeOperation = 'source-over';
  font = '10px sans-serif';
  lineWidth = 1;
  textAlign: CanvasTextAlign = 'start';
  textBaseline: CanvasTextBaseline = 'alphabetic';

  constructor(canvas: FakeCanvas) {
    this.canvas = canvas;
  }

  drawImage(): void {
    this.canvas.markVisible();
  }

  fillRect(): void {
    this.canvas.markVisible();
  }

  getImageData(): ImageData {
    return { data: this.canvas.pixelData(), width: this.canvas.width, height: this.canvas.height, colorSpace: 'srgb' } as ImageData;
  }

  measureText(text: string): TextMetrics {
    return {
      width: Array.from(text).length * 8,
      actualBoundingBoxAscent: 8,
      actualBoundingBoxDescent: 2
    } as TextMetrics;
  }
}

class FakeImage {
  static readonly instances: FakeImage[] = [];
  static autoLoad = true;
  static naturalSize: readonly [number, number] = [32, 24];

  crossOrigin: string | null = null;
  onload: ((event: Event) => unknown) | null = null;
  onerror: ((event: Event | string) => unknown) | null = null;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly width: number;
  readonly height: number;
  removedSource = false;
  #src = '';

  constructor() {
    this.naturalWidth = FakeImage.naturalSize[0];
    this.naturalHeight = FakeImage.naturalSize[1];
    this.width = this.naturalWidth;
    this.height = this.naturalHeight;
    FakeImage.instances.push(this);
  }

  get src(): string {
    return this.#src;
  }

  set src(value: string) {
    this.#src = value;
    if (!FakeImage.autoLoad || value.length === 0) return;
    queueMicrotask(() => {
      if (this.#src === value) this.onload?.({} as Event);
    });
  }

  removeAttribute(name: string): void {
    if (name !== 'src') return;
    this.#src = '';
    this.removedSource = true;
  }
}

const renderers = new Set<PrintLegendGraphicRenderer>();

beforeEach(() => {
  renderHarness.draws.length = 0;
  FakeCanvas.instances.length = 0;
  FakeImage.instances.length = 0;
  FakeImage.autoLoad = true;
  FakeImage.naturalSize = [32, 24];
  const body = { appendChild: () => undefined, removeChild: () => undefined };
  vi.stubGlobal('document', {
    body,
    createElement: (tagName: string) =>
      tagName === 'canvas'
        ? new FakeCanvas()
        : {
            style: {},
            innerHTML: '',
            offsetHeight: 12
          }
  });
  vi.stubGlobal('Image', FakeImage);
});

afterEach(() => {
  for (const renderer of renderers) renderer.destroy();
  renderers.clear();
  vi.unstubAllGlobals();
});

describe('PrintLegendGraphicRenderer', () => {
  it('renders a structured polygon into a fixed raster and releases it with the returned resource owner', async () => {
    const renderer = createRenderer();
    const symbol = structuredSymbol('polygon', {
      fill: { type: 'solid', color: '#d9f7be' },
      strokes: [{ color: '#389e0d', width: 2 }]
    });

    const resources = await renderer.prepare(legend(symbol), loadOptions());
    const output = resources.resolve(symbol) as unknown as FakeCanvas;

    expect(output).toBeInstanceOf(FakeCanvas);
    expect([output.width, output.height]).toEqual([64, 32]);
    expect(renderHarness.draws.length).toBeGreaterThan(0);
    expect(resources.resourceDescriptors).toEqual([]);

    resources.destroy();
    expect(resources.resolve(symbol)).toBeUndefined();
    expect([output.width, output.height]).toEqual([1, 1]);
    expect(() => resources.destroy()).not.toThrow();
  });

  it('uses the Callout presentation geometry and preserves its explicit label through fitting', async () => {
    const renderer = createRenderer();
    const border = lineStyles.polygon({
      color: '#1677ff',
      casing: { color: '#93c5fd', type: 'center', width: 1 },
      decoration: { type: 'inline-text', text: '边线' }
    });
    const symbol = structuredSymbol('callout', {
      ...border,
      fill: { type: 'solid', color: '#ffffff' },
      text: {
        text: '指挥所',
        fontSize: 12,
        padding: [4, 6, 4, 6],
        fill: { type: 'solid', color: '#111111' }
      },
      callout: { sizeMode: 'screen' }
    });

    const resources = await renderer.prepare(legend(symbol), loadOptions());
    const feature = renderHarness.draws[0]?.feature as Feature<Geometry>;
    const geometry = feature.getGeometry();

    expect(geometry).toBeInstanceOf(PresentedPolygonGeometry);
    const label = (geometry as PresentedPolygonGeometry).getPresentationLabel();
    expect(label?.text).toBe('指挥所');
    expect(label?.visualScale).toBeGreaterThan(0);
    expect((geometry as PresentedPolygonGeometry).getCoordinates()[0]).toHaveLength(8);
    expect(renderHarness.draws.some(({ style }) => (style as Style).getStroke()?.getColor() === '#1677ff')).toBe(true);
    expect(renderHarness.draws.some(({ style }) => (style as Style).getStroke()?.getColor() === '#93c5fd')).toBe(true);
    expect(renderHarness.draws.some(({ style }) => (style as Style).getText()?.getText() === '边线')).toBe(true);
    expect(renderHarness.draws.some(({ style }) => ((style as Style).getText()?.getText() as string | undefined)?.includes('指挥所') === true)).toBe(true);

    resources.destroy();
  });

  it.each(['rectangle-flag', 'triangle-flag'] as const)('fits the composite %s legend while preserving face, pole, and explicit text', async (shapeType) => {
    const renderer = createRenderer();
    const symbol = structuredSymbol(shapeType, {
      fill: { type: 'solid', color: '#ffffff' },
      strokes: [{ color: '#1677ff', width: 2 }],
      text: {
        text: '指挥旗帜',
        fontSize: 10,
        padding: [1, 2, 1, 2],
        fill: { type: 'solid', color: '#111111' }
      },
      flag: { sizeMode: 'map' }
    });

    const resources = await renderer.prepare(legend(symbol), loadOptions());
    const feature = renderHarness.draws[0]?.feature as Feature<Geometry>;
    const geometry = feature.getGeometry();
    if (!(geometry instanceof PresentedGeometryCollection)) throw new Error('Flag legend must use a GeometryCollection');
    const children = geometry.getPresentationChildren();
    const label = geometry.getPresentationLabel();

    expect(children.map((child) => child.getType())).toEqual(['Polygon', 'LineString']);
    expect(geometry.getExtent().every(Number.isFinite)).toBe(true);
    expect(label?.text.length).toBeGreaterThan(0);
    expect(label?.visualScale).toBeGreaterThan(0);
    expect(renderHarness.draws.some(({ style }) => (style as Style).getFill()?.getColor() === '#ffffff')).toBe(true);
    expect(renderHarness.draws.some(({ style }) => (style as Style).getStroke()?.getColor() === '#1677ff')).toBe(true);
    expect(renderHarness.draws.some(({ style }) => (style as Style).getText()?.getText() === label?.text)).toBe(true);

    resources.destroy();
  });

  it('preserves an explicit empty flag label through fitting instead of falling back to the source text', async () => {
    const renderer = createRenderer();
    const symbol = structuredSymbol('rectangle-flag', {
      fill: { type: 'solid', color: '#ffffff' },
      strokes: [{ color: '#1677ff', width: 2 }],
      text: {
        text: 'raw-flag-label',
        fontSize: 10,
        padding: [0, 30, 0, 30],
        fill: { type: 'solid', color: '#111111' }
      },
      flag: { sizeMode: 'map' }
    });

    const resources = await renderer.prepare(legend(symbol), loadOptions());
    const feature = renderHarness.draws[0]?.feature as Feature<Geometry>;
    const geometry = feature.getGeometry();
    if (!(geometry instanceof PresentedGeometryCollection)) throw new Error('Flag legend must use a GeometryCollection');
    const label = geometry.getPresentationLabel();
    const drawnTexts = renderHarness.draws.map(({ style }) => (style as Style).getText()?.getText());

    expect(label).toMatchObject({ text: '' });
    expect(label?.visualScale).toBeGreaterThan(0);
    expect(drawnTexts).toContain('');
    expect(drawnTexts).not.toContain('raw-flag-label');

    resources.destroy();
  });

  it('rejects an icon whose displacement cannot fit any staging budget and releases its isolated canvas', async () => {
    const renderer = createRenderer();
    const symbol = structuredSymbol('point', {
      symbol: { type: 'icon', src: uniqueIconSource('overflow'), size: [32, 24], displacement: [600, 0] }
    });

    await expect(renderer.prepare(legend(symbol), loadOptions())).rejects.toThrow(/legend-overflow/);

    const isolated = FakeCanvas.instances.find(({ maximumWidth, maximumHeight }) => maximumWidth === 32 && maximumHeight === 24);
    expect(isolated).toBeDefined();
    expect([isolated?.width, isolated?.height]).toEqual([1, 1]);
    expect(FakeImage.instances[0]?.removedSource).toBe(true);
  });

  it('rejects fully displaced manual text instead of returning a body-only raster', async () => {
    const renderer = createRenderer();
    const symbol = structuredSymbol('polygon', {
      fill: { type: 'solid', color: '#d9f7be' },
      text: {
        text: '不得静默裁切',
        fontSize: 14,
        offsetX: 1_000,
        fill: { type: 'solid', color: '#111111' }
      }
    });

    await expect(renderer.prepare(legend(symbol), loadOptions())).rejects.toThrow(/legend-overflow/);
    expect(renderHarness.draws).toHaveLength(0);
  });

  it('rejects repeat spacings that could exhaust synchronous arrow or linework layout before compilation', async () => {
    const renderer = createRenderer();
    const repeatedGlyph = {
      primitives: [{ type: 'circle' as const, center: [0, 0] as [number, number], radius: 2, fill: { type: 'solid' as const, color: '#ff4d4f' } }]
    };
    const symbols = [
      structuredSymbol('polyline', {
        strokes: [{ color: '#1677ff', width: 2 }],
        decorations: [{ type: 'arrow', placement: 'repeat', spacing: Number.MIN_VALUE }]
      }),
      structuredSymbol('polyline', {
        linework: {
          tracks: [{ offset: 0, stroke: { color: '#1677ff', width: 2 } }],
          decorations: [{ placement: { kind: 'repeat', spacing: Number.MIN_VALUE }, sequence: [repeatedGlyph] }],
          contour: { kind: 'open' }
        }
      })
    ];

    for (const symbol of symbols) {
      await expect(renderer.prepare(legend(symbol), loadOptions())).rejects.toThrow(/legend-overflow.*repeat spacing/u);
    }
    expect(renderHarness.draws).toHaveLength(0);
  });

  it('does not advance an active OpenLayers IconImage that has the same source', async () => {
    const renderer = createRenderer();
    const src = uniqueIconSource('shared');
    const active = new Icon({ src, size: [32, 24] });
    const cacheSet = vi.spyOn(iconImageCache, 'set');
    const symbol = structuredSymbol('point', {
      symbol: { type: 'icon', src, size: [32, 24], color: '#ff0000' }
    });

    expect(active.getImageState()).toBe(ImageState.IDLE);
    const resources = await renderer.prepare(legend(symbol), loadOptions());

    expect(active.getImageState()).toBe(ImageState.IDLE);
    expect(FakeImage.instances).toHaveLength(1);
    const renderedIcon = renderHarness.draws
      .map(({ style }) => (style as Style).getImage())
      .find((image): image is IsolatedCanvasIcon => image instanceof IsolatedCanvasIcon);
    expect(renderedIcon).toBeInstanceOf(IsolatedCanvasIcon);
    expect(renderedIcon?.getImage(1)).toBeInstanceOf(FakeCanvas);
    expect(FakeCanvas.instances.filter(({ maximumWidth, maximumHeight }) => maximumWidth === 32 && maximumHeight === 24)).toHaveLength(2);
    expect(cacheSet).not.toHaveBeenCalled();

    resources.destroy();
    cacheSet.mockRestore();
  });

  it('limits concurrent structured renders so high-DPI staging canvases cannot all stay live together', async () => {
    FakeImage.autoLoad = false;
    const renderer = createRenderer();
    const symbols = [iconSymbol('queue-a'), iconSymbol('queue-b'), iconSymbol('queue-c')];
    const outcome = renderer.prepare(
      {
        groups: [{ id: 'layer:default', title: 'default' }],
        items: symbols.map((symbol, index) => ({ id: `item-${index}`, groupId: 'layer:default', label: `sample-${index}`, symbol })),
        sourceRevision: 1,
        warnings: []
      },
      loadOptions()
    );

    await vi.waitFor(() => expect(FakeImage.instances).toHaveLength(2));
    for (const image of [...FakeImage.instances]) image.onload?.({} as Event);
    await vi.waitFor(() => expect(FakeImage.instances).toHaveLength(3));
    FakeImage.instances[2]?.onload?.({} as Event);
    const resources = await outcome;

    expect(FakeImage.instances).toHaveLength(3);
    resources.destroy();
  });

  it('cleans an in-flight Image when the caller aborts', async () => {
    FakeImage.autoLoad = false;
    const renderer = createRenderer();
    const controller = new AbortController();
    const symbol = iconSymbol('caller-abort');
    const outcome = renderer.prepare(legend(symbol), loadOptions(controller.signal)).then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error })
    );

    await vi.waitFor(() => expect(FakeImage.instances).toHaveLength(1));
    controller.abort();
    const result = await outcome;

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('Aborted rendering must reject');
    expect(result.error).toMatchObject({ code: 'cancelled' });
    expect(FakeImage.instances[0]).toMatchObject({ removedSource: true, onload: null, onerror: null });
  });

  it('aborts pending work on destroy, remains idempotent, and rejects later prepares', async () => {
    FakeImage.autoLoad = false;
    const renderer = createRenderer();
    const symbol = iconSymbol('renderer-destroy');
    const outcome = renderer.prepare(legend(symbol), loadOptions()).then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error })
    );

    await vi.waitFor(() => expect(FakeImage.instances).toHaveLength(1));
    renderer.destroy();
    expect(() => renderer.destroy()).not.toThrow();
    const result = await outcome;

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('Destroyed rendering must reject');
    expect(result.error).toMatchObject({ code: 'cancelled' });
    expect(FakeImage.instances[0]).toMatchObject({ removedSource: true, onload: null, onerror: null });
    await expect(renderer.prepare(legend(symbol), loadOptions())).rejects.toThrow(/destroyed/);
  });
});

function createRenderer(): PrintLegendGraphicRenderer {
  const renderer = new PrintLegendGraphicRenderer(new ShapeRegistry(basicShapeDefinitions), new StyleCompiler(new NativeRefRegistry()));
  renderers.add(renderer);
  return renderer;
}

function structuredSymbol(shapeType: PrintStructuredLegendSymbol['shapeType'], style: PrintStructuredLegendSymbol['style']): PrintStructuredLegendSymbol {
  return { kind: 'structured', shapeType, style };
}

function iconSymbol(id: string): PrintStructuredLegendSymbol {
  return structuredSymbol('point', { symbol: { type: 'icon', src: uniqueIconSource(id), size: [32, 24] } });
}

function legend(symbol: PrintStructuredLegendSymbol): PrintLegendResult {
  return {
    groups: [{ id: 'layer:default', title: 'default' }],
    items: [{ id: 'item', groupId: 'layer:default', label: 'sample', symbol }],
    sourceRevision: 1,
    warnings: []
  };
}

function loadOptions(signal: AbortSignal = new AbortController().signal): Readonly<{ signal: AbortSignal; timeoutMs: number; pixelRatio: number }> {
  return { signal, timeoutMs: 1_000, pixelRatio: 1 };
}

let iconSequence = 0;

function uniqueIconSource(name: string): string {
  iconSequence += 1;
  return `https://example.test/${name}-${iconSequence}.png`;
}
