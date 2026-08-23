import Feature from 'ol/Feature.js';
import ImageState from 'ol/ImageState.js';
import LineString from 'ol/geom/LineString.js';
import Point from 'ol/geom/Point.js';
import Polygon from 'ol/geom/Polygon.js';
import RenderFeature from 'ol/render/Feature.js';
import CircleStyle from 'ol/style/Circle.js';
import Icon from 'ol/style/Icon.js';
import { shared as iconImageCache } from 'ol/style/IconImageCache.js';
import RegularShape from 'ol/style/RegularShape.js';
import Style, { type StyleFunction, type StyleLike } from 'ol/style/Style.js';
import { describe, expect, it, vi } from 'vitest';
import { NativeRefRegistry } from '../src/adapters/openlayers/NativeRefRegistry.js';
import { PresentedGeometryCollection } from '../src/adapters/openlayers/PresentedGeometryCollection.js';
import { PresentedPolygonGeometry } from '../src/adapters/openlayers/PresentedPolygonGeometry.js';
import { IsolatedCanvasIcon } from '../src/adapters/openlayers/style/IsolatedCanvasIcon.js';
import { createTransparentStyleProxy, StyleCompiler } from '../src/adapters/openlayers/style/StyleCompiler.js';
import { createPatternFill, drawPatternFill, normalizePatternFill, type PatternCanvasContext } from '../src/adapters/openlayers/style/pattern.js';
import type { PatternFillSpec, StyleSpec } from '../src/core/style/types.js';
import { InvalidArgumentError } from '../src/core/errors.js';
import { coversCapabilities } from './fixtures/capabilityCoverage.js';

const iconSource = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="32" height="24"/%3E';

function styleFunction(style: StyleLike): StyleFunction {
  expect(typeof style).toBe('function');
  return style as StyleFunction;
}

function render(compiler: StyleCompiler, spec: StyleSpec, feature: Feature | RenderFeature, resolution = 1): Style[] {
  const output = styleFunction(compiler.compile(spec))(feature, resolution);
  if (output === undefined) return [];
  return Array.isArray(output) ? output : [output];
}

function point(coordinate: [number, number] = [0, 0]): Feature<Point> {
  return new Feature(new Point(coordinate));
}

function line(
  coordinates: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, 10]
  ]
): Feature<LineString> {
  return new Feature(new LineString(coordinates));
}

function geometryCoordinate(style: Style): number[] | undefined {
  const geometry = style.getGeometry();
  return geometry instanceof Point ? geometry.getCoordinates() : undefined;
}

interface CanvasHarness {
  readonly context: PatternCanvasContext;
  readonly pattern: CanvasPattern;
  readonly fillRect: ReturnType<typeof vi.fn>;
  readonly stroke: ReturnType<typeof vi.fn>;
  readonly fill: ReturnType<typeof vi.fn>;
  readonly arc: ReturnType<typeof vi.fn>;
  readonly moveTo: ReturnType<typeof vi.fn>;
  readonly lineTo: ReturnType<typeof vi.fn>;
  readonly createPattern: ReturnType<typeof vi.fn>;
}

function canvasHarness(): CanvasHarness {
  const pattern = { kind: 'canvas-pattern' } as unknown as CanvasPattern;
  const canvas = { width: 0, height: 0 };
  const fillRect = vi.fn();
  const stroke = vi.fn();
  const fill = vi.fn();
  const arc = vi.fn();
  const moveTo = vi.fn();
  const lineTo = vi.fn();
  const createPattern = vi.fn(() => pattern);
  const context = {
    canvas,
    beginPath: vi.fn(),
    moveTo,
    lineTo,
    stroke,
    arc,
    fill,
    fillRect,
    createPattern,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0
  } as unknown as PatternCanvasContext;
  return { context, pattern, fillRect, stroke, fill, arc, moveTo, lineTo, createPattern };
}

function compilerWithCanvas(viewRotation: () => number = () => 0): { compiler: StyleCompiler; canvases: CanvasHarness[] } {
  const canvases: CanvasHarness[] = [];
  const compiler = new StyleCompiler(new NativeRefRegistry(), {
    getViewRotation: viewRotation,
    createCanvasContext: (width, height) => {
      const harness = canvasHarness();
      (harness.context.canvas as { width: number; height: number }).width = width;
      (harness.context.canvas as { width: number; height: number }).height = height;
      canvases.push(harness);
      return harness.context;
    }
  });
  return { compiler, canvases };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}

describe('StyleCompiler', () => {
  coversCapabilities(
    'style-stroke-basic',
    'style-stroke-dash',
    'style-stroke-fit-pattern-once',
    'style-layered-outline',
    'style-fill-solid',
    'style-fill-pattern',
    'style-label-full',
    'style-icon-full',
    'style-screen-stable-offset',
    'style-native-feature-override',
    'style-polyline-static-arrow',
    'utils-pattern-fill-normalize',
    'utils-pattern-fill-render'
  );

  it('uses only the supplied frozen frame for one-off structured compilation', () => {
    const getViewRotation = vi.fn(() => {
      throw new Error('active View rotation must not be read');
    });
    const getLineworkViewport = vi.fn(() => {
      throw new Error('active View extent must not be read');
    });
    const compiler = new StyleCompiler(new NativeRefRegistry(), { getViewRotation, getLineworkViewport });

    const styles = compiler.compileAt(
      {
        symbol: { type: 'icon', src: iconSource, displacement: [10, 0], rotateWithView: true },
        linework: {
          tracks: [{ offset: 0, stroke: { color: '#1677ff', width: 2 } }],
          decorations: [
            {
              placement: { kind: 'repeat', spacing: 20 },
              sequence: [
                {
                  primitives: [{ type: 'circle', center: [0, 0], radius: 2, fill: { type: 'solid', color: '#ff4d4f' } }]
                }
              ]
            }
          ],
          contour: { kind: 'open' }
        }
      },
      line([
        [0, 0],
        [100, 0]
      ]),
      { resolution: 1, viewRotation: Math.PI / 2, viewport: { extent: [20, -10, 40, 10], renderBufferPx: 0 } }
    );

    const icon = styles.find((style) => style.getImage() instanceof Icon)?.getImage() as Icon | undefined;
    expect(icon?.getDisplacement()[0]).toBeCloseTo(0);
    expect(icon?.getDisplacement()[1]).toBeCloseTo(10);
    expect(styles.length).toBeGreaterThan(1);
    expect(getViewRotation).not.toHaveBeenCalled();
    expect(getLineworkViewport).not.toHaveBeenCalled();
  });

  it('uses an isolated loaded canvas without advancing an active IconImage for the same source', () => {
    const source = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="18" height="12"/%3E%23isolated';
    const active = new Icon({ src: source, size: [18, 12] });
    const cacheSet = vi.spyOn(iconImageCache, 'set');
    const isolated = { width: 18, height: 12 } as HTMLCanvasElement;
    const resolveIconImage = vi.fn(() => isolated);
    const compiler = new StyleCompiler(new NativeRefRegistry());

    const styles = compiler.compileAt({ symbol: { type: 'icon', src: source, size: [18, 12], color: '#ff0000' } }, point(), {
      resolution: 1,
      resolveIconImage
    });
    const compiled = styles[0]?.getImage();

    expect(compiled).toBeInstanceOf(IsolatedCanvasIcon);
    expect(compiled?.getImage(1)).toBe(isolated);
    expect(resolveIconImage).toHaveBeenCalledOnce();
    expect(active.getImageState()).toBe(ImageState.IDLE);
    expect(cacheSet).not.toHaveBeenCalled();
    cacheSet.mockRestore();
  });

  it('透明代理复用克隆并保留 PatternFill、Icon、Text 与 Decoration 的布局语义', () => {
    const { compiler } = compilerWithCanvas();
    const feature = line();
    const compiled = compiler.compile({
      fill: { type: 'pattern', pattern: 'cross', color: '#ff0000' },
      strokes: [{ color: '#00ff00', width: 4 }],
      symbol: { type: 'icon', src: iconSource, size: [32, 24], opacity: 0.8 },
      text: {
        text: 'proxy',
        fill: { type: 'solid', color: '#ffffff' },
        stroke: { color: '#000000', width: 2 },
        backgroundFill: { type: 'solid', color: '#333333' },
        backgroundStroke: { color: '#666666', width: 1 }
      },
      decorations: [{ type: 'arrow', placement: 'end' }]
    });
    const visible = styleFunction(compiled)(feature, 1) as Style[];
    const proxyFunction = createTransparentStyleProxy(compiled);
    const first = proxyFunction(feature, 1) as Style[];
    const second = proxyFunction(feature, 1) as Style[];

    expect(second).not.toBe(first);
    expect(second).toEqual(first);
    expect(second.every((style, index) => style === first[index])).toBe(true);
    expect(first[0]).not.toBe(visible[0]);
    expect(first[0].getFill()?.getColor()).toEqual([0, 0, 0, 0]);
    expect(first[0].getStroke()?.getColor()).toEqual([0, 0, 0, 0]);
    expect(first[0].getImage()?.getOpacity()).toBe(0);
    expect(first[0].getText()?.getFill()?.getColor()).toEqual([0, 0, 0, 0]);
    expect(first[0].getText()?.getStroke()?.getColor()).toEqual([0, 0, 0, 0]);
    expect(first[0].getText()?.getBackgroundFill()?.getColor()).toEqual([0, 0, 0, 0]);
    expect(first[0].getText()?.getBackgroundStroke()?.getColor()).toEqual([0, 0, 0, 0]);
    expect(first.at(-1)?.getImage()?.getOpacity()).toBe(0);
    expect(visible[0].getImage()?.getOpacity()).toBe(0.8);
  });

  it('compiles circle points and every icon option from frozen structured input', () => {
    const { compiler } = compilerWithCanvas();
    const circleStyles = render(
      compiler,
      {
        symbol: {
          type: 'circle',
          radius: 7,
          fill: { type: 'solid', color: [22, 119, 255, 0.5] },
          stroke: { color: '#ffffff', width: 2, lineDash: [2, 1], lineCap: 'round', lineJoin: 'bevel', miterLimit: 4 }
        },
        zIndex: 3
      },
      point()
    );
    const circle = circleStyles[0].getImage();
    expect(circle).toBeInstanceOf(CircleStyle);
    expect((circle as CircleStyle).getRadius()).toBe(7);
    expect((circle as CircleStyle).getFill()?.getColor()).toEqual([22, 119, 255, 0.5]);
    expect((circle as CircleStyle).getStroke()?.getLineDash()).toEqual([2, 1]);
    expect(circleStyles[0].getZIndex()).toBe(3);

    const spec = deepFreeze<StyleSpec>({
      symbol: {
        type: 'icon',
        src: iconSource,
        size: [32, 24],
        color: [10, 20, 30, 0.5],
        offset: [3, 4],
        displacement: [6, 8],
        scale: [1.5, 0.75],
        rotation: 30,
        rotateWithView: false,
        anchor: [2, 3],
        anchorOrigin: 'bottom-right',
        anchorXUnits: 'pixels',
        anchorYUnits: 'pixels',
        origin: 'top-right',
        opacity: 0.6,
        crossOrigin: 'anonymous'
      }
    });
    const icon = render(compiler, spec, point())[0].getImage();

    expect(icon).toBeInstanceOf(Icon);
    expect((icon as Icon).getSrc()).toBe(iconSource);
    expect((icon as Icon).getSize()).toEqual([32, 24]);
    expect((icon as Icon).getColor()).toEqual([10, 20, 30, 0.5]);
    expect((icon as Icon).getOpacity()).toBe(0.6);
    expect((icon as Icon).getScale()).toEqual([1.5, 0.75]);
    expect((icon as Icon).getRotation()).toBeCloseTo(Math.PI / 6);
    expect((icon as Icon).getRotateWithView()).toBe(false);
    const displacement = (icon as Icon).getDisplacement();
    const anchor = (icon as Icon).getAnchor();
    expect(anchor?.[0]).toBeCloseTo(30 - displacement[0] / 1.5);
    expect(anchor?.[1]).toBeCloseTo(21 + displacement[1] / 0.75);
    expect((icon as Icon).getOrigin()).toBeNull();
  });

  it('composes split fonts, background styles, padding, angles, and screen-space offsets', () => {
    let viewRotation = Math.PI / 2;
    const { compiler } = compilerWithCanvas(() => viewRotation);
    const spec: StyleSpec = {
      symbol: {
        type: 'icon',
        src: iconSource,
        displacement: [10, 5],
        rotation: 90,
        rotateWithView: true
      },
      text: {
        text: 'screen',
        font: '99px ignored',
        fontFamily: 'Inter, sans-serif',
        fontSize: 14,
        fontWeight: 'bold',
        fontStyle: 'italic',
        fill: { type: 'solid', color: '#111111' },
        stroke: { color: '#ffffff', width: 2 },
        backgroundFill: { type: 'solid', color: '#eeeeee' },
        backgroundStroke: { color: '#333333', width: 1 },
        padding: [1, 2, 3, 4],
        offsetX: 10,
        offsetY: 5,
        scale: [1, 1.25],
        textAlign: 'right',
        textBaseline: 'alphabetic',
        rotation: 90,
        rotateWithView: true,
        overflow: true,
        placement: 'line',
        maxAngle: 45,
        repeat: 80,
        justify: 'left',
        keepUpright: false
      }
    };

    const first = render(compiler, spec, point())[0];
    const icon = first.getImage() as Icon;
    const text = first.getText();

    expect(icon.getDisplacement()[0]).toBeCloseTo(-10);
    expect(icon.getDisplacement()[1]).toBeCloseTo(-5);
    expect(text?.getOffsetX()).toBeCloseTo(-10);
    expect(text?.getOffsetY()).toBeCloseTo(5);
    expect(text?.getFont()).toBe('italic bold 14px Inter, sans-serif');
    expect(text?.getFill()?.getColor()).toBe('#111111');
    expect(text?.getStroke()?.getColor()).toBe('#ffffff');
    expect(text?.getBackgroundFill()?.getColor()).toBe('#eeeeee');
    expect(text?.getBackgroundStroke()?.getColor()).toBe('#333333');
    expect(text?.getPadding()).toEqual([1, 2, 3, 4]);
    expect(text?.getScale()).toEqual([1, 1.25]);
    expect(text?.getTextAlign()).toBe('right');
    expect(text?.getTextBaseline()).toBe('alphabetic');
    expect(text?.getRotation()).toBeCloseTo(Math.PI / 2);
    expect(text?.getMaxAngle()).toBeCloseTo(Math.PI / 4);
    expect(text?.getRepeat()).toBe(80);
    expect(text?.getJustify()).toBe('left');
    expect(text?.getKeepUpright()).toBe(false);

    viewRotation = Math.PI;
    const changedView = render(compiler, spec, point())[0];
    expect(changedView.getImage()).not.toBe(icon);

    const noViewCompensation = render(
      compiler,
      {
        symbol: { type: 'icon', src: iconSource, displacement: [10, 5], rotation: 90, rotateWithView: false },
        text: { text: 'fixed', offsetX: 10, offsetY: 5, rotation: 90, rotateWithView: false }
      },
      point()
    )[0];
    expect((noViewCompensation.getImage() as Icon).getDisplacement()[0]).toBeCloseTo(-5);
    expect((noViewCompensation.getImage() as Icon).getDisplacement()[1]).toBeCloseTo(10);
    expect(noViewCompensation.getText()?.getOffsetX()).toBeCloseTo(-5);
    expect(noViewCompensation.getText()?.getOffsetY()).toBeCloseTo(-10);
  });

  it('orders multiple strokes back-to-front and keeps fill, symbol, and text only on the foreground style', () => {
    const { compiler } = compilerWithCanvas();
    const styles = render(
      compiler,
      {
        strokes: [
          { color: '#000000', width: 12 },
          { color: '#ffffff', width: 7 },
          { color: '#1677ff', width: 3 }
        ],
        fill: { type: 'solid', color: '#1677ff33' },
        symbol: { type: 'circle', radius: 5, fill: { type: 'solid', color: '#1677ff' } },
        text: { text: 'foreground' },
        zIndex: 10
      },
      new Feature(
        new Polygon([
          [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 0]
          ]
        ])
      )
    );

    expect(styles.map((style) => style.getStroke()?.getColor())).toEqual(['#000000', '#ffffff', '#1677ff']);
    expect(styles.map((style) => style.getZIndex())).toEqual([10, 10, 10]);
    expect(styles[0].getFill()).toBeNull();
    expect(styles[0].getImage()).toBeNull();
    expect(styles[0].getText()).toBeNull();
    expect(styles[1].getFill()).toBeNull();
    expect(styles[2].getFill()?.getColor()).toBe('#1677ff33');
    expect(styles[2].getImage()).toBeInstanceOf(CircleStyle);
    expect(styles[2].getText()?.getText()).toBe('foreground');

    expect(render(compiler, { fill: { type: 'solid', color: '#f00' } }, point())).toHaveLength(1);
  });

  it('renders a presented Polygon label at its explicit center without reusing frame fill or text offsets', () => {
    const { compiler } = compilerWithCanvas(() => Math.PI / 3);
    const geometry = new PresentedPolygonGeometry(
      [
        [
          [0, 0],
          [10, 0],
          [10, 6],
          [0, 0]
        ]
      ],
      { coordinate: [5, 3], text: '自动\n换行' }
    );
    const feature = new Feature(geometry);
    const spec: StyleSpec = {
      fill: { type: 'solid', color: '#ffffff' },
      strokes: [
        { color: '#222222', width: 4 },
        { color: '#000000', width: 1 }
      ],
      text: {
        text: 'raw',
        fill: { type: 'solid', color: '#123456' },
        stroke: { color: '#ffffff', width: 2 },
        backgroundFill: { type: 'solid', color: '#ff0000' },
        backgroundStroke: { color: '#00ff00', width: 1 },
        offsetX: 14,
        offsetY: 8,
        textAlign: 'right',
        textBaseline: 'alphabetic',
        rotation: 45,
        rotateWithView: true,
        placement: 'line'
      }
    };

    const styles = render(compiler, spec, feature);
    expect(styles).toHaveLength(3);
    expect(styles[0].getText()).toBeNull();
    expect(styles[1].getText()).toBeNull();
    expect(styles[1].getFill()?.getColor()).toBe('#ffffff');
    expect(geometryCoordinate(styles[2])).toEqual([5, 3]);
    const text = styles[2].getText();
    expect(text?.getText()).toBe('自动\n换行');
    expect(text?.getFill()?.getColor()).toBe('#123456');
    expect(text?.getStroke()?.getColor()).toBe('#ffffff');
    expect(text?.getBackgroundFill()).toBeNull();
    expect(text?.getBackgroundStroke()).toBeNull();
    expect(text?.getOffsetX()).toBe(0);
    expect(text?.getOffsetY()).toBeCloseTo(0);
    expect(text?.getTextAlign()).toBe('center');
    expect(text?.getTextBaseline()).toBe('middle');
    expect(text?.getRotation()).toBe(0);
    expect(text?.getRotateWithView()).toBe(false);
    expect(text?.getPlacement()).toBe('point');

    geometry.setPresentationLabel({ coordinate: [6, 4], text: 'changed' });
    const changed = render(compiler, spec, feature);
    expect(changed).not.toBe(styles);
    expect(geometryCoordinate(changed[2])).toEqual([6, 4]);
    expect(changed[2].getText()?.getText()).toBe('changed');
  });

  it('renders a GeometryCollection presentation label independently from its shared face and pole paint', () => {
    const { compiler } = compilerWithCanvas();
    const geometry = new PresentedGeometryCollection(
      [
        new Polygon([
          [
            [0, 10],
            [12, 10],
            [12, 4],
            [0, 4],
            [0, 10]
          ]
        ]),
        new LineString([
          [0, 0],
          [0, 10]
        ])
      ],
      { coordinate: [6, 7], text: '旗\n帜', visualScale: 1.5 }
    );
    const feature = new Feature(geometry);
    const spec: StyleSpec = {
      fill: { type: 'solid', color: '#ffffff' },
      strokes: [{ color: '#222222', width: 2 }],
      text: { text: 'raw', fontSize: 12, padding: [1, 2, 3, 4] }
    };

    const styles = render(compiler, spec, feature);
    expect(styles).toHaveLength(2);
    expect(styles[0].getFill()?.getColor()).toBe('#ffffff');
    expect(styles[0].getStroke()?.getColor()).toBe('#222222');
    expect(styles[0].getText()).toBeNull();
    expect(geometryCoordinate(styles[1])).toEqual([6, 7]);
    expect(styles[1].getText()?.getText()).toBe('旗\n帜');
    expect(styles[1].getText()?.getScale()).toBe(1.5);
    expect(styles[1].getText()?.getPadding()).toEqual([1.5, 3, 4.5, 6]);

    geometry.setPresentationLabel({ coordinate: [7, 8], text: '更新' });
    const changed = render(compiler, spec, feature);
    expect(changed).not.toBe(styles);
    expect(geometryCoordinate(changed[1])).toEqual([7, 8]);
    expect(changed[1].getText()?.getText()).toBe('更新');
  });

  it('adds an invisible face-and-pole hit corridor when an explicit presentation has text only', () => {
    const { compiler } = compilerWithCanvas();
    const geometry = new PresentedGeometryCollection(
      [
        new Polygon([
          [
            [0, 10],
            [12, 10],
            [12, 4],
            [0, 4],
            [0, 10]
          ]
        ]),
        new LineString([
          [0, 0],
          [0, 10]
        ])
      ],
      { coordinate: [6, 7], text: '旗帜' }
    );
    const feature = new Feature(geometry);
    const parts = compiler.compilePresentationLabelParts({ text: { text: '旗帜' } });
    const base = styleFunction(parts.base)(feature, 1) as Style[];
    const label = styleFunction(parts.label)(feature, 1) as Style[];

    expect(base).toHaveLength(1);
    expect(base[0].getFill()?.getColor()).toEqual([0, 0, 0, 0]);
    expect(base[0].getStroke()?.getColor()).toEqual([0, 0, 0, 0]);
    expect(base[0].getStroke()?.getWidth()).toBe(6);
    expect(base[0].getText()).toBeNull();
    expect(base[0].getZIndex()).toBeUndefined();
    expect(label).toHaveLength(1);
    expect(label[0].getText()?.getText()).toBe('旗帜');

    const wideParts = compiler.compilePresentationLabelParts({ strokes: [{ color: '#222222', width: 4 }], text: { text: '旗帜' } }, 2);
    const wideBase = styleFunction(wideParts.base)(feature, 1) as Style[];
    expect(wideBase.at(-1)?.getStroke()?.getColor()).toEqual([0, 0, 0, 0]);
    expect(wideBase.at(-1)?.getStroke()?.getWidth()).toBe(8);
  });

  it('applies a presentation label visualScale to the whole Callout while leaving ordinary styles unchanged', () => {
    const { compiler } = compilerWithCanvas();
    const spec: StyleSpec = {
      strokes: [{ color: '#222222', width: 2, lineDash: [3, 5], lineDashOffset: 1 }],
      text: {
        text: 'raw',
        fill: { type: 'solid', color: '#123456' },
        stroke: { color: '#ffffff', width: 1 },
        padding: [1, 2, 3, 4]
      }
    };
    const coordinates = [
      [
        [0, 0],
        [20, 0],
        [20, 10],
        [0, 0]
      ]
    ];
    const geometry = new PresentedPolygonGeometry(coordinates, { coordinate: [10, 5], text: 'scaled', visualScale: 2 });
    const feature = new Feature(geometry);

    const scaled = render(compiler, spec, feature);
    expect(scaled[0].getStroke()?.getWidth()).toBe(4);
    expect(scaled[0].getStroke()?.getLineDash()).toEqual([6, 10]);
    expect(scaled[0].getStroke()?.getLineDashOffset()).toBe(2);
    expect(scaled[1].getText()?.getScale()).toBe(2);
    expect(scaled[1].getText()?.getPadding()).toEqual([2, 4, 6, 8]);

    geometry.setPresentationLabel({ coordinate: [10, 5], text: 'scaled', visualScale: 0.5 });
    const reduced = render(compiler, spec, feature);
    expect(reduced).not.toBe(scaled);
    expect(reduced[0].getStroke()?.getWidth()).toBe(1);
    expect(reduced[0].getStroke()?.getLineDash()).toEqual([1.5, 2.5]);
    expect(reduced[0].getStroke()?.getLineDashOffset()).toBe(0.5);
    expect(reduced[1].getText()?.getScale()).toBe(0.5);
    expect(reduced[1].getText()?.getPadding()).toEqual([0.5, 1, 1.5, 2]);

    const ordinary = render(compiler, spec, new Feature(new Polygon(coordinates)));
    expect(ordinary[0].getStroke()?.getWidth()).toBe(2);
    expect(ordinary[0].getStroke()?.getLineDash()).toEqual([3, 5]);
    expect(ordinary[0].getStroke()?.getLineDashOffset()).toBe(1);
    expect(ordinary[0].getText()?.getScale()).toBeUndefined();
    expect(ordinary[0].getText()?.getPadding()).toEqual([1, 2, 3, 4]);

    const defaultWidthParts = compiler.compilePresentationLabelParts({ strokes: [{}], text: { text: 'raw' } }, 3);
    const defaultWidthResult = styleFunction(defaultWidthParts.base)(feature, 1);
    const defaultWidth = defaultWidthResult === undefined ? [] : Array.isArray(defaultWidthResult) ? defaultWidthResult : [defaultWidthResult];
    expect(defaultWidth[0].getStroke()?.getWidth()).toBe(3);
  });

  it('keeps fitPatternOnce fitted to the already scaled presentation geometry', () => {
    const { compiler } = compilerWithCanvas();
    const geometry = new PresentedPolygonGeometry(
      [
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
          [0, 0]
        ]
      ],
      { coordinate: [5, 5], text: 'scaled', visualScale: 2 }
    );
    const feature = new Feature(geometry);
    const parts = compiler.compilePresentationLabelParts({ strokes: [{ lineDash: [2, 2], fitPatternOnce: true }], text: { text: 'raw' } }, 2);
    const result = styleFunction(parts.base)(feature, 1);
    const styles = result === undefined ? [] : Array.isArray(result) ? result : [result];

    expect(styles[0].getStroke()?.getLineDash()).toEqual([20, 20]);
  });

  it('splits an explicit presentation label from every non-text style branch', () => {
    let fontRevision = 0;
    const getFontRevision = vi.fn(() => fontRevision);
    const canvases: CanvasHarness[] = [];
    const compiler = new StyleCompiler(new NativeRefRegistry(), {
      getFontRevision,
      measureTextWidth: () => 16,
      createCanvasContext: (width, height) => {
        const harness = canvasHarness();
        (harness.context.canvas as { width: number; height: number }).width = width;
        (harness.context.canvas as { width: number; height: number }).height = height;
        canvases.push(harness);
        return harness.context;
      }
    });
    const spec: StyleSpec = {
      fill: { type: 'solid', color: '#ffffff' },
      strokes: [
        { color: '#222222', width: 4 },
        { color: '#135724', width: 1 }
      ],
      symbol: { type: 'circle', radius: 4, fill: { type: 'solid', color: '#ffffff' } },
      text: {
        text: 'raw',
        fontFamily: 'sans-serif',
        fontSize: 14,
        fill: { type: 'pattern', pattern: 'dot' },
        offsetX: 10,
        rotation: 30,
        rotateWithView: true
      },
      decorations: [{ type: 'arrow', placement: 'end' }],
      zIndex: 9
    };
    const parts = compiler.compilePresentationLabelParts(spec, 2);
    const lineFeature = line([
      [0, 0],
      [40, 0]
    ]);
    const lineBase = styleFunction(parts.base)(lineFeature, 1) as Style[];

    expect(lineBase.every((style) => style.getText() === null)).toBe(true);
    expect(lineBase.some((style) => style.getImage() instanceof RegularShape)).toBe(true);
    expect(styleFunction(parts.label)(lineFeature, 1)).toEqual([]);

    const geometry = new PresentedPolygonGeometry(
      [
        [
          [0, 0],
          [20, 0],
          [20, 10],
          [0, 0]
        ]
      ],
      { coordinate: [10, 5], text: 'wrapped\nlabel' }
    );
    const feature = new Feature(geometry);
    const frameStyles = styleFunction(parts.base)(feature, 1) as Style[];
    const labelStyles = styleFunction(parts.label)(feature, 1) as Style[];

    expect(frameStyles.every((style) => style.getText() === null)).toBe(true);
    expect(frameStyles.some((style) => style.getFill()?.getColor() === '#ffffff')).toBe(true);
    expect(frameStyles.some((style) => style.getStroke()?.getColor() === '#135724')).toBe(true);
    expect(frameStyles[0].getStroke()?.getWidth()).toBe(8);
    expect(frameStyles[1].getStroke()?.getWidth()).toBe(2);
    expect(labelStyles).toHaveLength(1);
    expect(geometryCoordinate(labelStyles[0])).toEqual([10, 5]);
    expect(labelStyles[0].getFill()).toBeNull();
    expect(labelStyles[0].getStroke()).toBeNull();
    expect(labelStyles[0].getImage()).toBeNull();
    expect(labelStyles[0].getZIndex()).toBe(9);
    expect(labelStyles[0].getText()?.getText()).toBe('wrapped\nlabel');
    expect(labelStyles[0].getText()?.getScale()).toBe(2);
    expect(labelStyles[0].getText()?.getOffsetX()).toBe(0);
    expect(labelStyles[0].getText()?.getRotation()).toBe(0);
    expect(canvases.at(-1)?.context.strokeStyle).toBe('#135724');

    const lineworkParts = compiler.compilePresentationLabelParts({
      text: { text: 'raw' },
      linework: {
        contour: { kind: 'open' },
        tracks: [{ offset: 0, stroke: { color: '#246813', width: 2 } }],
        inlineText: {
          text: 'linework text',
          fontFamily: 'sans-serif',
          fontSize: 12,
          fontWeight: 'normal',
          fontStyle: 'normal',
          fill: { type: 'solid', color: '#000000' },
          gapPadding: 2
        }
      }
    });
    const lineworkBase = styleFunction(lineworkParts.base)(lineFeature, 1) as Style[];
    const lineworkLabel = styleFunction(lineworkParts.label)(feature, 1) as Style[];
    expect(lineworkBase.every((style) => style.getText() === null)).toBe(true);
    expect(lineworkBase.some((style) => style.getStroke()?.getColor() === '#246813')).toBe(true);

    fontRevision += 1;
    const fontChanged = styleFunction(lineworkParts.label)(feature, 1) as Style[];
    expect(fontChanged).not.toBe(lineworkLabel);
    expect(fontChanged[0].getText()?.getText()).toBe('wrapped\nlabel');
    expect(getFontRevision).toHaveBeenCalled();

    geometry.setPresentationLabel({ coordinate: [12, 6], text: 'wider label' });
    const labelChanged = styleFunction(parts.label)(feature, 1) as Style[];
    expect(labelChanged).not.toBe(labelStyles);
    expect(geometryCoordinate(labelChanged[0])).toEqual([12, 6]);
    expect(labelChanged[0].getText()?.getText()).toBe('wider label');
  });

  it('splits Callout Linework text while preserving cutouts and scaling every paint branch', () => {
    const compiler = new StyleCompiler(new NativeRefRegistry(), { measureTextWidth: () => 24 });
    const spec: StyleSpec = {
      fill: { type: 'solid', color: '#ffffff' },
      text: { text: 'raw label', fontSize: 14 },
      linework: {
        contour: { kind: 'closed', rings: 'outer', seam: 'preserve-spacing' },
        tracks: [{ offset: 0, stroke: { color: '#112233', width: 2, lineDash: [4, 2], lineDashOffset: 1 } }],
        casing: { color: '#ffee00', type: 'center', width: 2 },
        inlineText: {
          text: '边线',
          placement: { kind: 'center' },
          fontFamily: 'sans-serif',
          fontSize: 12,
          fontWeight: 'normal',
          fontStyle: 'normal',
          fill: { type: 'solid', color: '#000000' },
          gapPadding: 3
        }
      }
    };
    const geometry = new PresentedPolygonGeometry(
      [
        [
          [0, 0],
          [100, 0],
          [100, 40],
          [0, 40],
          [0, 0]
        ]
      ],
      { coordinate: [50, 20], text: 'wrapped\nlabel', visualScale: 2 }
    );
    const feature = new Feature(geometry);
    const parts = compiler.compilePresentationLabelParts(spec, 2);
    const base = styleFunction(parts.base)(feature, 1) as Style[];
    const labels = styleFunction(parts.label)(feature, 1) as Style[];
    const casing = base.find((item) => item.getStroke()?.getColor() === '#ffee00');
    const tracks = base.filter((item) => item.getStroke()?.getColor() === '#112233');

    expect(base.every((item) => item.getText() === null)).toBe(true);
    expect(casing?.getStroke()?.getWidth()).toBe(12);
    expect(tracks.length).toBeGreaterThan(0);
    expect(tracks.every((item) => item.getStroke()?.getWidth() === 4)).toBe(true);
    expect(tracks.every((item) => item.getStroke()?.getLineDash()?.join(',') === '8,4')).toBe(true);
    expect(tracks.some((item) => item.getStroke()?.getLineDashOffset() === 2)).toBe(true);
    expect(tracks.some((item) => item.getStroke()?.getLineDashOffset() !== 2)).toBe(true);
    expect(tracks.every((item) => item.getGeometry() instanceof LineString)).toBe(true);
    expect(labels.map((item) => item.getText()?.getText()).sort()).toEqual(['wrapped\nlabel', '边线'].sort());
    expect(
      labels
        .find((item) => item.getText()?.getText() === '边线')
        ?.getText()
        ?.getFont()
    ).toContain('24px');
    expect(labels.every((item) => item.getFill() === null && item.getStroke() === null && item.getImage() === null)).toBe(true);

    const presentation = compiler.compilePresentation(spec, feature);
    const first = presentation.resolve(feature, 1);
    const firstTrack = first.find((item) => item.getStroke()?.getColor() === '#112233');
    const firstTrackIndex = first.findIndex((item) => item === firstTrack);
    const inlineTextIndex = first.findIndex((item) => item.getText()?.getText() === '边线');
    const centeredTextIndex = first.findIndex((item) => item.getText()?.getText() === 'wrapped\nlabel');
    const firstRevision = presentation.revision;
    expect(firstTrack?.getStroke()?.getWidth()).toBe(4);
    expect(firstTrackIndex).toBeGreaterThanOrEqual(0);
    expect(inlineTextIndex).toBeGreaterThan(firstTrackIndex);
    expect(centeredTextIndex).toBeGreaterThan(inlineTextIndex);
    expect(presentation.resolve(feature, 1).find((item) => item.getStroke()?.getColor() === '#112233')).toBe(firstTrack);
    expect(presentation.revision).toBe(firstRevision);

    geometry.setPresentationLabel({ coordinate: [50, 20], text: 'wrapped\nlabel', visualScale: 0.5 });
    const scaledDown = presentation.resolve(feature, 1);
    expect(
      scaledDown
        .find((item) => item.getStroke()?.getColor() === '#112233')
        ?.getStroke()
        ?.getWidth()
    ).toBe(1);
    expect(
      scaledDown
        .find((item) => item.getText()?.getText() === '边线')
        ?.getText()
        ?.getFont()
    ).toContain('6px');
    expect(presentation.revision).toBeGreaterThan(firstRevision);
    presentation.destroy();
  });

  it('keeps the presentation label slot stable while synchronizing movement and wrapped text', () => {
    const { compiler } = compilerWithCanvas();
    const coordinates = [
      [
        [0, 0],
        [10, 0],
        [10, 6],
        [0, 0]
      ]
    ];
    const canonical = new Feature(new Polygon(coordinates));
    const geometry = new PresentedPolygonGeometry(coordinates, { coordinate: [5, 3], text: '第一\n帧' });
    geometry.setPresentationLabel({ ...geometry.getPresentationLabel()!, visualScale: 2 });
    const presentation = new Feature(geometry);
    const compiled = compiler.compilePresentation(
      {
        fill: { type: 'solid', color: '#ffffff' },
        strokes: [{ color: '#222222', width: 2, lineDash: [2, 4], lineDashOffset: 1 }],
        text: { text: 'raw', fill: { type: 'solid', color: '#123456' }, padding: [1, 2, 3, 4] }
      },
      canonical
    );

    const initial = compiled.resolve(presentation, 1);
    const initialStyles = [...initial];
    const labelStyle = initialStyles.at(-1);
    const labelPoint = labelStyle?.getGeometry();
    expect(labelPoint).toBeInstanceOf(Point);
    expect((labelPoint as Point).getCoordinates()).toEqual([5, 3]);
    expect(labelStyle?.getText()?.getText()).toBe('第一\n帧');
    expect(compiled.revision).toBe(1);
    expect(initialStyles[0].getStroke()?.getWidth()).toBe(4);
    expect(initialStyles[0].getStroke()?.getLineDash()).toEqual([4, 8]);
    expect(initialStyles[0].getStroke()?.getLineDashOffset()).toBe(2);
    expect(labelStyle?.getText()?.getScale()).toBe(2);
    expect(labelStyle?.getText()?.getPadding()).toEqual([2, 4, 6, 8]);

    geometry.translate(100, 20);
    const translated = compiled.resolve(presentation, 1);
    expect(translated).toBe(initial);
    expect([...translated]).toEqual(initialStyles);
    expect(labelStyle?.getGeometry()).toBe(labelPoint);
    expect((labelPoint as Point).getCoordinates()).toEqual([105, 23]);

    geometry.setPresentationLabel({ coordinate: [106, 24], text: '第二\n帧' });
    geometry.setPresentationLabel({ ...geometry.getPresentationLabel()!, visualScale: 0.5 });
    const updated = compiled.resolve(presentation, 1);
    expect(updated).toBe(initial);
    expect(labelStyle?.getGeometry()).toBe(labelPoint);
    expect((labelPoint as Point).getCoordinates()).toEqual([106, 24]);
    expect(labelStyle?.getText()?.getText()).toBe('第二\n帧');
    expect(compiled.revision).toBe(1);
    expect(initialStyles[0].getStroke()?.getWidth()).toBe(1);
    expect(initialStyles[0].getStroke()?.getLineDash()).toEqual([1, 2]);
    expect(initialStyles[0].getStroke()?.getLineDashOffset()).toBe(0.5);
    expect(labelStyle?.getText()?.getScale()).toBe(0.5);
    expect(labelStyle?.getText()?.getPadding()).toEqual([0.5, 1, 1.5, 2]);

    geometry.setPresentationLabel({ coordinate: [107, 25], text: '', visualScale: 0.75 });
    const empty = compiled.resolve(presentation, 1);
    expect(empty).toBe(initial);
    expect(labelStyle?.getGeometry()).toBe(labelPoint);
    expect((labelPoint as Point).getCoordinates()).toEqual([107, 25]);
    expect(labelStyle?.getText()?.getText()).toBe('');
    expect(labelStyle?.getText()?.getScale()).toBe(0.75);
    expect(labelStyle?.getText()?.getPadding()).toEqual([0.75, 1.5, 2.25, 3]);
    expect(compiled.revision).toBe(1);

    compiled.destroy();
  });

  it('normalizes and draws every pattern variant with color inheritance and defaults', () => {
    const { compiler, canvases } = compilerWithCanvas();
    const variants = ['diagonal', 'cross', 'dot', 'horizontal', 'vertical'] as const;

    for (const pattern of variants) {
      const styles = render(
        compiler,
        {
          strokes: [{ color: '#111111', width: 8 }, { width: 4 }, { color: [22, 119, 255, 0.5], width: 2 }],
          fill: { type: 'pattern', pattern }
        },
        new Feature(
          new Polygon([
            [
              [0, 0],
              [10, 0],
              [10, 10],
              [0, 0]
            ]
          ])
        )
      );
      expect(styles.at(-1)?.getFill()?.getColor()).toBe(canvases.at(-1)?.pattern);
      expect(canvases.at(-1)?.context.strokeStyle).toBe('rgba(22, 119, 255, 0.5)');
    }

    const invalid: PatternFillSpec = {
      type: 'pattern',
      pattern: 'dot',
      color: [255, 0, 0],
      size: 30,
      lineWidth: 0,
      dotRadius: Number.NaN,
      backgroundColor: [255, 255, 255, 0.25]
    };
    const normalized = normalizePatternFill(invalid);
    expect(normalized).toMatchObject({
      pattern: 'dot',
      color: 'rgba(255, 0, 0, 1)',
      backgroundColor: 'rgba(255, 255, 255, 0.25)',
      size: 16,
      lineWidth: 1,
      dotRadius: 1.5
    });
    const harness = canvasHarness();
    expect(createPatternFill(invalid, undefined, () => harness.context)).toBe(harness.pattern);
    expect(harness.fillRect).toHaveBeenCalledWith(0, 0, 16, 16);
    expect(harness.arc).toHaveBeenCalledWith(8, 8, 1.5, 0, Math.PI * 2);

    for (const pattern of variants) {
      const drawHarness = canvasHarness();
      drawPatternFill(drawHarness.context, normalizePatternFill({ type: 'pattern', pattern }));
      if (pattern === 'dot') expect(drawHarness.fill).toHaveBeenCalledTimes(1);
      else expect(drawHarness.stroke).toHaveBeenCalled();
    }
  });

  it('inherits circle pattern color from its own stroke, the foreground stroke, then black', () => {
    const { compiler, canvases } = compilerWithCanvas();

    render(
      compiler,
      {
        strokes: [{ color: '#background' }, { color: '#foreground' }, { width: 2 }],
        symbol: {
          type: 'circle',
          radius: 6,
          fill: { type: 'pattern', pattern: 'dot' },
          stroke: { color: '#circle' }
        }
      },
      point()
    );
    expect(canvases.at(-1)?.context.strokeStyle).toBe('#circle');

    render(
      compiler,
      {
        strokes: [{ color: '#background' }, { color: '#foreground' }, { width: 2 }],
        symbol: {
          type: 'circle',
          radius: 6,
          fill: { type: 'pattern', pattern: 'dot' },
          stroke: { width: 1 }
        }
      },
      point()
    );
    expect(canvases.at(-1)?.context.strokeStyle).toBe('#foreground');

    render(
      compiler,
      {
        symbol: {
          type: 'circle',
          radius: 6,
          fill: { type: 'pattern', pattern: 'dot' }
        }
      },
      point()
    );
    expect(canvases.at(-1)?.context.strokeStyle).toBe('#000000');
  });

  it('uses an OffscreenCanvas structurally when no document is available', () => {
    const harness = canvasHarness();
    class FakeOffscreenCanvas {
      readonly width: number;
      readonly height: number;

      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }

      getContext(kind: string): PatternCanvasContext | null {
        return kind === '2d' ? harness.context : null;
      }
    }
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
    try {
      expect(createPatternFill({ type: 'pattern', pattern: 'dot' })).toBe(harness.pattern);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('fits one complete dash cycle to rendered path length with positive safe values', () => {
    const { compiler } = compilerWithCanvas();
    const feature = line([
      [0, 0],
      [60, 0],
      [60, 40]
    ]);
    const spec: StyleSpec = { strokes: [{ color: '#f00', width: 2, lineDash: [2, 3], fitPatternOnce: true }] };

    const dashAtTwo = render(compiler, spec, feature, 2)[0].getStroke()?.getLineDash() ?? [];
    const dashAtFour = render(compiler, spec, feature, 4)[0].getStroke()?.getLineDash() ?? [];

    expect(dashAtTwo.reduce((sum, value) => sum + value, 0)).toBeCloseTo(50);
    expect(dashAtTwo[1] / dashAtTwo[0]).toBeCloseTo(1.5);
    expect(dashAtFour.reduce((sum, value) => sum + value, 0)).toBeCloseTo(25);
    expect(dashAtFour.every((value) => Number.isFinite(value) && value > 0)).toBe(true);
  });

  it('duplicates an odd dash array before fitting one complete canvas cycle', () => {
    const { compiler } = compilerWithCanvas();
    const feature = line([
      [0, 0],
      [60, 0]
    ]);
    const dash = render(compiler, { strokes: [{ color: '#f00', lineDash: [1, 2, 3], fitPatternOnce: true }] }, feature, 2)[0]
      .getStroke()
      ?.getLineDash();

    expect(dash).toEqual([2.5, 5, 7.5, 2.5, 5, 7.5]);
    expect(dash?.reduce((sum, value) => sum + value, 0)).toBeCloseTo(30);
  });

  it('places start, end, per-segment, repeated, and custom-icon arrows without mutating base geometry', () => {
    const { compiler } = compilerWithCanvas();
    const feature = line();
    const geometry = feature.getGeometry();
    const base: StyleSpec = { strokes: [{ color: '#1677ff', width: 3 }] };

    const start = render(compiler, { ...base, decorations: [{ type: 'arrow', placement: 'start' }] }, feature);
    const end = render(compiler, { ...base, decorations: [{ type: 'arrow', placement: 'end' }] }, feature);
    const segments = render(compiler, { ...base, decorations: [{ type: 'arrow', placement: 'each-segment' }] }, feature);
    const repeated = render(compiler, { ...base, decorations: [{ type: 'arrow', placement: 'repeat', offset: 2, spacing: 5 }] }, feature, 1);
    const custom = render(
      compiler,
      {
        ...base,
        decorations: [{ type: 'arrow', placement: 'end', symbol: { type: 'icon', src: iconSource, scale: 2 } }]
      },
      feature
    );

    expect(geometryCoordinate(start[1])).toEqual([0, 0]);
    expect(geometryCoordinate(end[1])).toEqual([10, 10]);
    expect(segments.slice(1).map(geometryCoordinate)).toEqual([
      [10, 0],
      [10, 10]
    ]);
    expect(repeated.slice(1).map(geometryCoordinate)).toEqual([
      [2, 0],
      [7, 0],
      [10, 2],
      [10, 7]
    ]);
    expect(start[1].getImage()).toBeInstanceOf(RegularShape);
    expect((start[1].getImage() as RegularShape).getFill()?.getColor() as string).toBe('#1677ff');
    expect((start[1].getImage() as RegularShape).getRotation()).toBeCloseTo(-Math.PI / 2);
    expect((end[1].getImage() as RegularShape).getRotation()).toBeCloseTo(0);
    expect(custom[1].getImage()).toBeInstanceOf(Icon);
    expect((custom[1].getImage() as Icon).getColor()).toEqual([22, 119, 255, 1]);
    expect(feature.getGeometry()).toBe(geometry);
    expect(render(compiler, { ...base, decorations: [{ type: 'arrow', placement: 'end' }] }, point())).toHaveLength(1);
  });

  it('uses repeat defaults and rejects unsafe arrow spacing or offsets', () => {
    const { compiler } = compilerWithCanvas();
    const feature = line();
    const defaults = render(compiler, { strokes: [{ color: '#f00' }], decorations: [{ type: 'arrow', placement: 'repeat' }] }, feature, 1);

    expect(defaults.slice(1).map(geometryCoordinate)).toEqual([[0, 0]]);
    expect(() => compiler.compile({ decorations: [{ type: 'arrow', placement: 'repeat', spacing: 0 }] })).toThrow(InvalidArgumentError);
    expect(() => compiler.compile({ decorations: [{ type: 'arrow', placement: 'repeat', spacing: -1 }] })).toThrow(InvalidArgumentError);
    expect(() => compiler.compile({ decorations: [{ type: 'arrow', placement: 'repeat', offset: -1 }] })).toThrow(InvalidArgumentError);
  });

  it('只在几何或分辨率依赖发生变化时重建样式', () => {
    let viewRotation = 0;
    const getViewRotation = vi.fn(() => viewRotation);
    const { compiler } = compilerWithCanvas(getViewRotation);
    const spec: StyleSpec = {
      strokes: [{ color: '#f00', lineDash: [2, 2], fitPatternOnce: true }],
      decorations: [{ type: 'arrow', placement: 'end' }]
    };
    const firstFeature = line();
    const secondFeature = line();
    const compiled = styleFunction(compiler.compile(spec));

    const first = compiled(firstFeature, 1) as Style[];
    expect(compiled(firstFeature, 1)).toBe(first);
    const other = compiled(secondFeature, 1) as Style[];
    expect(other).not.toBe(first);
    expect(other[0]).not.toBe(first[0]);

    firstFeature.changed();
    const featureChanged = compiled(firstFeature, 1) as Style[];
    expect(featureChanged).toBe(first);

    firstFeature.getGeometry()?.setCoordinates([
      [0, 0],
      [20, 0]
    ]);
    const geometryChanged = compiled(firstFeature, 1) as Style[];
    expect(geometryChanged).not.toBe(featureChanged);
    expect(geometryCoordinate(geometryChanged.at(-1) as Style)).toEqual([20, 0]);

    const resolutionChanged = compiled(firstFeature, 2) as Style[];
    expect(resolutionChanged).not.toBe(geometryChanged);

    firstFeature.setGeometry(
      new LineString([
        [0, 0],
        [40, 0]
      ])
    );
    const geometryReplaced = compiled(firstFeature, 2) as Style[];
    expect(geometryReplaced).not.toBe(resolutionChanged);
    expect(geometryCoordinate(geometryReplaced.at(-1) as Style)).toEqual([40, 0]);

    viewRotation = Math.PI / 3;
    const viewChanged = compiled(firstFeature, 2) as Style[];
    expect(viewChanged).toBe(geometryReplaced);
    expect(getViewRotation).not.toHaveBeenCalled();
  });

  it('展示样式按完整路径预分配装饰池，并在 grow 几何往返变化时复用 Style 和 Point', () => {
    const { compiler } = compilerWithCanvas();
    const completeCoordinates: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [20, 10]
    ];
    const canonical = line(completeCoordinates);
    const presentation = line(completeCoordinates);
    const compiled = compiler.compilePresentation(
      {
        strokes: [{ color: '#1677ff', width: 3 }],
        decorations: [
          { type: 'arrow', placement: 'start' },
          { type: 'arrow', placement: 'end' },
          { type: 'arrow', placement: 'each-segment' },
          { type: 'arrow', placement: 'repeat', spacing: 5 }
        ]
      },
      canonical
    );

    const warmed = compiled.resolve(presentation, 1);
    const warmedStyles = [...warmed];
    const warmedPoints = warmedStyles.slice(1).map((style) => style.getGeometry());
    expect(warmedStyles).toHaveLength(13);
    expect(warmedPoints.every((geometry) => geometry instanceof Point)).toBe(true);

    presentation.getGeometry().setCoordinates([
      [0, 0],
      [5, 0]
    ]);
    const shortened = compiled.resolve(presentation, 1);
    expect(shortened).toBe(warmed);
    expect(shortened).toHaveLength(6);

    presentation.getGeometry().setCoordinates(completeCoordinates);
    const restored = compiled.resolve(presentation, 1);
    expect(restored).toBe(warmed);
    expect([...restored]).toEqual(warmedStyles);
    expect(restored.slice(1).map((style) => style.getGeometry())).toEqual(warmedPoints);

    for (let frame = 0; frame < 300; frame += 1) {
      presentation.getGeometry().setCoordinates(completeCoordinates.map((coordinate) => [...coordinate] as [number, number]));
      const stable = compiled.resolve(presentation, 1);
      expect([...stable]).toEqual(warmedStyles);
      expect(stable.slice(1).map((style) => style.getGeometry())).toEqual(warmedPoints);
    }

    compiled.destroy();
  });

  it('要素、几何、分辨率和视图变化时复用静态样式对象', () => {
    let viewRotation = 0;
    const getViewRotation = vi.fn(() => viewRotation);
    const { compiler, canvases } = compilerWithCanvas(getViewRotation);
    const feature = line([
      [0, 0],
      [10, 0]
    ]);
    const originalGeometry = feature.getGeometry();
    const getCoordinates = vi.spyOn(originalGeometry, 'getCoordinates');
    const compiled = styleFunction(
      compiler.compile({
        strokes: [{ color: '#000', width: 2 }],
        fill: { type: 'pattern', pattern: 'dot', color: '#1677ff' },
        symbol: { type: 'icon', src: iconSource, rotateWithView: true },
        text: { text: 'static', rotateWithView: true }
      })
    );

    const first = compiled(feature, 1) as Style[];
    expect(
      compiled(
        line([
          [100, 100],
          [110, 110]
        ]),
        1
      )
    ).toBe(first);
    feature.changed();
    expect(compiled(feature, 1)).toBe(first);
    originalGeometry.setCoordinates([
      [0, 0],
      [30, 0]
    ]);
    expect(compiled(feature, 2)).toBe(first);
    feature.setGeometry(
      new LineString([
        [100, 100],
        [200, 200]
      ])
    );
    viewRotation = Math.PI / 2;
    expect(compiled(feature, 4)).toBe(first);

    expect(canvases).toHaveLength(1);
    expect(getCoordinates).not.toHaveBeenCalled();
    expect(getViewRotation).not.toHaveBeenCalled();
  });

  it('重复箭头随分辨率重建且不读取视图旋转', () => {
    const getViewRotation = vi.fn(() => Math.PI / 2);
    const { compiler } = compilerWithCanvas(getViewRotation);
    const feature = line([
      [0, 0],
      [20, 0]
    ]);
    const compiled = styleFunction(compiler.compile({ strokes: [{ color: '#000' }], decorations: [{ type: 'arrow', placement: 'repeat', spacing: 5 }] }));

    const atOne = compiled(feature, 1) as Style[];
    expect(compiled(feature, 1)).toBe(atOne);
    const atTwo = compiled(feature, 2) as Style[];
    expect(atTwo).not.toBe(atOne);
    expect(atOne.slice(1).map(geometryCoordinate)).toEqual([
      [0, 0],
      [5, 0],
      [10, 0],
      [15, 0],
      [20, 0]
    ]);
    expect(atTwo.slice(1).map(geometryCoordinate)).toEqual([
      [0, 0],
      [10, 0],
      [20, 0]
    ]);
    expect(getViewRotation).not.toHaveBeenCalled();
  });

  it('视图旋转时只重建具有屏幕偏移的样式', () => {
    let viewRotation = 0;
    const getViewRotation = vi.fn(() => viewRotation);
    const { compiler } = compilerWithCanvas(getViewRotation);
    const feature = point();
    const compiled = styleFunction(
      compiler.compile({
        symbol: { type: 'icon', src: iconSource, displacement: [10, 5], rotateWithView: true },
        text: { text: 'offset', offsetX: 6, offsetY: 2, rotateWithView: true }
      })
    );

    const first = compiled(feature, 1) as Style[];
    expect(compiled(feature, 2)).toBe(first);
    viewRotation = Math.PI / 2;
    const rotated = compiled(feature, 2) as Style[];
    expect(rotated).not.toBe(first);
    expect((rotated[0].getImage() as Icon).getDisplacement()[0]).toBeCloseTo(-5);
    expect((rotated[0].getImage() as Icon).getDisplacement()[1]).toBeCloseTo(10);
    expect(rotated[0].getText()?.getOffsetX()).toBeCloseTo(-2);
    expect(rotated[0].getText()?.getOffsetY()).toBeCloseTo(-6);
    expect(getViewRotation).toHaveBeenCalledTimes(3);
  });

  it('几何或屏幕偏移旋转变化前复用自定义箭头样式', () => {
    let viewRotation = 0;
    const getViewRotation = vi.fn(() => viewRotation);
    const { compiler } = compilerWithCanvas(getViewRotation);
    const feature = line([
      [0, 0],
      [10, 0]
    ]);
    const compiled = styleFunction(
      compiler.compile({
        strokes: [{ color: '#1677ff' }],
        decorations: [{ type: 'arrow', placement: 'end', symbol: { type: 'icon', src: iconSource, displacement: [8, 0] } }]
      })
    );

    const first = compiled(feature, 1) as Style[];
    expect(compiled(feature, 2)).toBe(first);
    viewRotation = Math.PI / 2;
    const rotated = compiled(feature, 2) as Style[];
    expect(rotated).not.toBe(first);
    expect((rotated[1].getImage() as Icon).getDisplacement()[0]).toBeCloseTo(0);
    expect((rotated[1].getImage() as Icon).getDisplacement()[1]).toBeCloseTo(8);
  });

  it('does not read Feature coordinates for geometry-independent styles', () => {
    const { compiler } = compilerWithCanvas();
    const feature = line();
    const geometry = feature.getGeometry();
    const getCoordinates = vi.spyOn(geometry, 'getCoordinates');
    const compiled = styleFunction(compiler.compile({ strokes: [{ color: '#000', width: 2 }] }));

    const first = compiled(feature, 1) as Style[];
    expect(compiled(feature, 1)).toBe(first);
    expect(getCoordinates).not.toHaveBeenCalled();
  });

  it('extracts one path per compile when fit dashes and arrows both need geometry', () => {
    const { compiler } = compilerWithCanvas();
    const feature = line();
    const getCoordinates = vi.spyOn(feature.getGeometry(), 'getCoordinates');
    const compiled = styleFunction(
      compiler.compile({
        strokes: [{ color: '#000', lineDash: [2, 2], fitPatternOnce: true }],
        decorations: [{ type: 'arrow', placement: 'end' }]
      })
    );

    const first = compiled(feature, 1) as Style[];
    expect(getCoordinates).toHaveBeenCalledTimes(1);
    expect(compiled(feature, 1)).toBe(first);
    expect(getCoordinates).toHaveBeenCalledTimes(1);
  });

  it('caches static RenderFeature styles without reading flat coordinates', () => {
    const { compiler } = compilerWithCanvas();
    const renderFeature = new RenderFeature('LineString', [0, 0, 10, 0, 10, 10], [6], 2, {}, 'render-line');
    const getGeometry = vi.spyOn(renderFeature, 'getGeometry');
    const getFlatCoordinates = vi.spyOn(renderFeature, 'getFlatCoordinates');
    const getEnds = vi.spyOn(renderFeature, 'getEnds');
    const compiled = styleFunction(compiler.compile({ strokes: [{ color: '#000', width: 2 }] }));

    const styles = compiled(renderFeature, 1) as Style[];
    expect(styles[0].getStroke()?.getColor()).toBe('#000');
    expect(compiled(renderFeature, 1)).toBe(styles);
    expect(getGeometry).not.toHaveBeenCalled();
    expect(getFlatCoordinates).not.toHaveBeenCalled();
    expect(getEnds).not.toHaveBeenCalled();
  });

  it('does not cache fitPatternOnce for a RenderFeature without revisions', () => {
    const { compiler } = compilerWithCanvas();
    const renderFeature = new RenderFeature('LineString', [0, 0, 10, 0, 10, 10], [6], 2, {}, 'render-line');
    const getFlatCoordinates = vi.spyOn(renderFeature, 'getFlatCoordinates');
    const compiled = styleFunction(compiler.compile({ strokes: [{ color: '#000', lineDash: [2, 2], fitPatternOnce: true }] }));

    const first = compiled(renderFeature, 1) as Style[];
    const second = compiled(renderFeature, 1) as Style[];
    expect(second).not.toBe(first);
    expect(getFlatCoordinates).toHaveBeenCalledTimes(2);
  });

  it('recompiles RenderFeature arrows and observes public ends changes without a coordinate fingerprint', () => {
    const { compiler } = compilerWithCanvas();
    const renderFeature = new RenderFeature('MultiLineString', [0, 0, 10, 0, 20, 0, 30, 0], [4, 8], 2, {}, 'render-lines');
    const ends = renderFeature.getEnds();
    expect(ends).not.toBeNull();
    const getFlatCoordinates = vi.spyOn(renderFeature, 'getFlatCoordinates');
    const compiled = styleFunction(compiler.compile({ strokes: [{ color: '#000', width: 2 }], decorations: [{ type: 'arrow', placement: 'end' }] }));

    const first = compiled(renderFeature, 1) as Style[];
    expect(first.slice(1).map(geometryCoordinate)).toEqual([
      [10, 0],
      [30, 0]
    ]);
    const unchanged = compiled(renderFeature, 1) as Style[];
    expect(unchanged).not.toBe(first);

    (ends as number[])[0] = 6;
    const changed = compiled(renderFeature, 1) as Style[];
    expect(changed).not.toBe(unchanged);
    expect(changed.slice(1).map(geometryCoordinate)).toEqual([[20, 0]]);
    expect(getFlatCoordinates).toHaveBeenCalledTimes(3);
  });

  it('resolves native styles one-way to the exact registered identity', () => {
    const registry = new NativeRefRegistry();
    const native = [new Style(), new Style()];
    const reference = registry.registerStyle(native);
    const compiler = new StyleCompiler(registry);

    expect(compiler.compile(reference)).toBe(native);
  });
});
