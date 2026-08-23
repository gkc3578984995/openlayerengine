import { describe, expect, it } from 'vitest';
import { basicShapeDefinitions } from '../src/builtins/shapes/basic.js';
import { flagDefinitions } from '../src/builtins/shapes/flag.js';
import type { Coordinate, Pixel } from '../src/core/common/types.js';
import type { PreparedWorldEdit } from '../src/core/common/worldWrap.js';
import { ElementStore } from '../src/core/element/ElementStore.js';
import { InvalidArgumentError, UnsupportedOperationError } from '../src/core/errors.js';
import type { DrawInteractionPort } from '../src/core/ports/DrawInteractionPort.js';
import type {
  EditInteractionEvent,
  EditInteractionHandle,
  EditInteractionPort,
  EditInteractionRenderState,
  EditInteractionSpec
} from '../src/core/ports/EditInteractionPort.js';
import { ShapeRegistry } from '../src/core/shape/ShapeRegistry.js';
import type { FlagShapeType, ShapePresentationContext, ShapeState } from '../src/core/shape/types.js';
import { assertStyleShapeCompatibility } from '../src/core/style/compatibility.js';
import { createNativeStyleRef, type ElementStyleState, type StyleSpec } from '../src/core/style/types.js';
import { assertStructuredStyleSpec } from '../src/core/style/validation.js';
import { DrawService } from '../src/services/draw/DrawService.js';
import { InteractionCoordinator } from '../src/services/events/InteractionCoordinator.js';
import { StyleService } from '../src/services/style/StyleService.js';
import { identityShapeProjection } from './helpers/shapeProjection.js';
import { createTestShapePresentation } from './helpers/shapePresentation.js';

const [rectangleFlagDefinition, triangleFlagDefinition] = flagDefinitions;

const context: ShapePresentationContext = Object.freeze({
  toPixel: (coordinate: Coordinate): Pixel => [coordinate[0], -coordinate[1]],
  toCoordinate: (pixel: Pixel, template?: Coordinate): Coordinate => (template?.length === 3 ? [pixel[0], -pixel[1], template[2]] : [pixel[0], -pixel[1]]),
  measureTextWidth: (_font, text) => Array.from(text).length * 10,
  measureTextHeight: () => 20,
  getResolution: () => 1
});

const style: StyleSpec = {
  strokes: [{ color: '#222222', width: 2 }],
  fill: { type: 'solid', color: '#ffffff' },
  text: { text: 'ABCD', fontSize: 16, padding: [0, 0, 0, 0], fill: { type: 'solid', color: '#111111' } }
};

function resolutionContext(resolution: number): ShapePresentationContext {
  return Object.freeze({
    ...context,
    toPixel: (coordinate: Coordinate): Pixel => [coordinate[0] / resolution, -coordinate[1] / resolution],
    toCoordinate: (pixel: Pixel, template?: Coordinate): Coordinate =>
      template?.length === 3 ? [pixel[0] * resolution, -pixel[1] * resolution, template[2]] : [pixel[0] * resolution, -pixel[1] * resolution],
    getResolution: () => resolution
  });
}

function selectionPixelSize(
  geometry: { readonly coordinates: readonly (readonly Coordinate[])[] },
  presentationContext: ShapePresentationContext
): readonly [number, number] {
  const pixels = geometry.coordinates[0].map(presentationContext.toPixel);
  const xs = pixels.map(([x]) => x);
  const ys = pixels.map(([, y]) => y);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
}

function state<T extends FlagShapeType>(type: T, size: readonly [number, number] = [100, 80]): ShapeState<T> {
  return { type, poleBase: [0, 0], size, referenceResolution: 1 } as ShapeState<T>;
}

class FakeEditPort implements EditInteractionPort {
  readonly renders: Readonly<EditInteractionRenderState>[] = [];
  listener: ((event: EditInteractionEvent) => void) | undefined;

  open(spec: Readonly<EditInteractionSpec>, listener: (event: EditInteractionEvent) => void): EditInteractionHandle {
    this.listener = listener;
    const placement: PreparedWorldEdit = Object.freeze({
      controlPoints: Object.freeze(spec.controlPoints.map((coordinate) => [...coordinate] as Coordinate)),
      handoff: Object.freeze({ kind: 'identity' as const })
    });
    return Object.freeze({
      placement,
      render: (renderState: Readonly<EditInteractionRenderState>) => this.renders.push(renderState),
      destroy: () => undefined
    });
  }

  emit(event: EditInteractionEvent): void {
    if (this.listener === undefined) throw new Error('Edit port is not open');
    this.listener(event);
  }
}

describe('Flag ShapeDefinition', () => {
  it.each(flagDefinitions)('uses two draw points, captures resolution and exposes a canonical two-point skeleton for $type', (definition) => {
    expect(definition.controlPointPolicy).toEqual({ previewMin: 2, completeMin: 2, completeMax: 2, autoFinish: 2 });
    expect(definition.pathContour).toBeUndefined();
    expect(definition.createDraft([[0, 0]])).toBeUndefined();
    const raw = definition.createDraft([
      [10, 20],
      [70, 100]
    ]);
    if (raw === undefined) throw new Error('Flag draft should be available after two points');
    const materialized = definition.presentation!.materialize!(raw, context);
    expect(materialized).toEqual({ type: definition.type, poleBase: [10, 20], size: [60, 80], referenceResolution: 1 });
    expect(Object.isFrozen(materialized)).toBe(true);
    expect(Object.isFrozen(materialized.poleBase)).toBe(true);
    expect(Object.isFrozen(materialized.size)).toBe(true);

    const canonical = definition.toRenderGeometry({
      type: definition.type,
      poleBase: [10, 20, 7],
      size: [60, 80],
      referenceResolution: 2
    } as never);
    expect(canonical).toEqual({
      type: 'polyline',
      coordinates: [
        [10, 20, 7],
        [130, 180, 7]
      ]
    });
    expect([...definition.capabilities]).toEqual(['draw', 'edit', 'translate']);
  });

  it('keeps the previous left-facing direction when a Draw preview lands exactly on the pole', () => {
    const materialize = rectangleFlagDefinition.presentation!.materialize!;
    const leftDraft = rectangleFlagDefinition.createDraft([
      [0, 0],
      [-40, 60]
    ]);
    const verticalDraft = rectangleFlagDefinition.createDraft([
      [0, 0],
      [0, 60]
    ]);
    if (leftDraft === undefined || verticalDraft === undefined) throw new Error('Flag drafts are unavailable');
    const left = materialize(leftDraft, context);
    const vertical = materialize(verticalDraft, context, left);

    expect(left.size).toEqual([-40, 60]);
    expect(vertical.size).toEqual([-8, 60]);
  });

  it('presents a rectangle face then pole, with a primitive full-envelope selection Polygon', () => {
    const rendered = rectangleFlagDefinition.presentation!.present(state('rectangle-flag'), style, context);
    expect(rendered.geometry.type).toBe('geometry-collection');
    if (rendered.geometry.type !== 'geometry-collection') throw new Error('Rectangle flag must present as a geometry collection');
    expect(rendered.geometry.children).toEqual([
      {
        type: 'polygon',
        coordinates: [
          [
            [0, 80],
            [100, 80],
            [100, 40],
            [0, 40],
            [0, 80]
          ]
        ]
      },
      {
        type: 'polyline',
        coordinates: [
          [0, 0],
          [0, 80]
        ]
      }
    ]);
    expect(rendered.geometry.label).toEqual({ coordinate: [50, 60], text: 'ABCD', visualScale: 1 });
    expect(rendered.selectionGeometry).toEqual({
      type: 'polygon',
      coordinates: [
        [
          [0, 80],
          [100, 80],
          [100, 0],
          [0, 0],
          [0, 80]
        ]
      ]
    });
  });

  it('presents the triangular face and uses its middle-half inscribed text region', () => {
    const rendered = triangleFlagDefinition.presentation!.present(state('triangle-flag'), { fill: style.fill, text: style.text }, context);
    if (rendered.geometry.type !== 'geometry-collection') throw new Error('Triangle flag must present as a geometry collection');
    expect(rendered.geometry.children[0]).toEqual({
      type: 'polygon',
      coordinates: [
        [
          [0, 80],
          [100, 60],
          [0, 40],
          [0, 80]
        ]
      ]
    });
    expect(rendered.geometry.children[1]).toEqual({
      type: 'polyline',
      coordinates: [
        [0, 0],
        [0, 80]
      ]
    });
    expect(rendered.geometry.label).toEqual({ coordinate: [25, 60], text: 'ABCD', visualScale: 1 });
  });

  it('wraps words and CJK by grapheme, ellipsizes overflow per safe area, and never mutates source text', () => {
    const source = 'WORD中文ABCDE';
    const textStyle: StyleSpec = { text: { text: source, fontSize: 16, padding: [0, 0, 0, 0] } };
    const rectangle = rectangleFlagDefinition.presentation!.present(state('rectangle-flag', [40, 80]), textStyle, context);
    const triangle = triangleFlagDefinition.presentation!.present(state('triangle-flag', [40, 80]), textStyle, context);
    if (rectangle.geometry.type !== 'geometry-collection' || triangle.geometry.type !== 'geometry-collection') {
      throw new Error('Flags must present as geometry collections');
    }

    expect(rectangle.geometry.label?.text).toBe('WORD\n中文…');
    expect(triangle.geometry.label?.text).toBe('W…');
    expect(rectangle.geometry.label?.coordinate).toEqual([20, 60]);
    expect(triangle.geometry.label?.coordinate).toEqual([10, 60]);
    expect(textStyle.text?.text).toBe(source);

    const tooNarrow = rectangleFlagDefinition.presentation!.present(state('rectangle-flag', [5, 80]), { text: { text: 'A', padding: [0, 0, 0, 0] } }, context);
    if (tooNarrow.geometry.type !== 'geometry-collection') throw new Error('Flag must present as a geometry collection');
    expect(tooNarrow.geometry.label).toEqual({ coordinate: [2.5, 60], text: '', visualScale: 1 });

    const scaledEmpty = rectangleFlagDefinition.presentation!.present(
      { type: 'rectangle-flag', poleBase: [0, 0], size: [5, 80], referenceResolution: 2 },
      { text: { text: 'A', padding: [0, 0, 0, 0] } },
      resolutionContext(1)
    );
    if (scaledEmpty.geometry.type !== 'geometry-collection') throw new Error('Flag must present as a geometry collection');
    expect(scaledEmpty.geometry.label?.text).toBe('');
    expect(scaledEmpty.geometry.label?.visualScale).toBe(2);

    const wideGraphemeContext: ShapePresentationContext = Object.freeze({
      ...context,
      measureTextWidth: (_font, text) => (text.includes('宽') ? 20 + (text.includes('…') ? 10 : 0) : Array.from(text).length * 10)
    });
    const ellipsizedGrapheme = rectangleFlagDefinition.presentation!.present(
      state('rectangle-flag', [15, 80]),
      { text: { text: '宽', padding: [0, 0, 0, 0] } },
      wideGraphemeContext
    );
    if (ellipsizedGrapheme.geometry.type !== 'geometry-collection') throw new Error('Flag must present as a geometry collection');
    expect(ellipsizedGrapheme.geometry.label?.text).toBe('…');
  });

  it('defaults to map scaling while screen mode stays at fixed CSS-pixel size', () => {
    const requested: ShapeState<'rectangle-flag'> = { type: 'rectangle-flag', poleBase: [0, 0], size: [100, 80], referenceResolution: 2 };
    const zoomedIn = resolutionContext(1);
    const zoomedOut = resolutionContext(4);
    const mapIn = rectangleFlagDefinition.presentation!.present(requested, style, zoomedIn);
    const mapOut = rectangleFlagDefinition.presentation!.present(requested, style, zoomedOut);
    const screenIn = rectangleFlagDefinition.presentation!.present(requested, { ...style, flag: { sizeMode: 'screen' } }, zoomedIn);
    const screenOut = rectangleFlagDefinition.presentation!.present(requested, { ...style, flag: { sizeMode: 'screen' } }, zoomedOut);
    if (
      mapIn.selectionGeometry?.type !== 'polygon' ||
      mapOut.selectionGeometry?.type !== 'polygon' ||
      screenIn.selectionGeometry?.type !== 'polygon' ||
      screenOut.selectionGeometry?.type !== 'polygon' ||
      mapIn.geometry.type !== 'geometry-collection' ||
      mapOut.geometry.type !== 'geometry-collection' ||
      screenIn.geometry.type !== 'geometry-collection' ||
      screenOut.geometry.type !== 'geometry-collection'
    ) {
      throw new Error('Flag must expose collection presentation and Polygon selection geometry');
    }

    expect(selectionPixelSize(mapIn.selectionGeometry, zoomedIn)).toEqual([200, 160]);
    expect(selectionPixelSize(mapOut.selectionGeometry, zoomedOut)).toEqual([50, 40]);
    expect(mapIn.geometry.label?.visualScale).toBe(2);
    expect(mapOut.geometry.label?.visualScale).toBe(0.5);
    expect(selectionPixelSize(screenIn.selectionGeometry, zoomedIn)).toEqual([100, 80]);
    expect(selectionPixelSize(screenOut.selectionGeometry, zoomedOut)).toEqual([100, 80]);
    expect(screenIn.geometry.label?.visualScale).toBe(1);
    expect(screenOut.geometry.label?.visualScale).toBe(1);
  });

  it.each(flagDefinitions)('remains screen-up under a rotated coordinate transform for $type', (definition) => {
    const scale = 3;
    const angle = Math.PI / 5;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const rotatedContext: ShapePresentationContext = Object.freeze({
      ...context,
      toPixel: (coordinate): Pixel => [
        20 + scale * (coordinate[0] * cosine - coordinate[1] * sine),
        30 + scale * (coordinate[0] * sine + coordinate[1] * cosine)
      ],
      toCoordinate: (pixel, template): Coordinate => {
        const x = (pixel[0] - 20) / scale;
        const y = (pixel[1] - 30) / scale;
        const coordinate = [x * cosine + y * sine, -x * sine + y * cosine];
        return template?.length === 3 ? [coordinate[0], coordinate[1], template[2]] : coordinate;
      }
    });
    const rendered = definition.presentation!.present(
      { type: definition.type, poleBase: [10, 20], size: [100, 80], referenceResolution: 1 } as never,
      { ...style, flag: { sizeMode: 'screen' } },
      rotatedContext
    );
    if (rendered.geometry.type !== 'geometry-collection' || rendered.geometry.children[1].type !== 'polyline') {
      throw new Error('Flag collection must contain its pole second');
    }
    const [base, top] = rendered.geometry.children[1].coordinates.map(rotatedContext.toPixel);
    expect(top[0]).toBeCloseTo(base[0]);
    expect(base[1] - top[1]).toBeCloseTo(80);
    if (rendered.selectionGeometry?.type !== 'polygon') throw new Error('Flag selection geometry must be Polygon');
    const [width, height] = selectionPixelSize(rendered.selectionGeometry, rotatedContext);
    expect(width).toBeCloseTo(100);
    expect(height).toBeCloseTo(80);
  });

  it.each(flagDefinitions)('supports horizontal flipping while keeping the pole screen-up for $type', (definition) => {
    const presentation = definition.presentation!;
    const initial = { type: definition.type, poleBase: [0, 0], size: [100, 80], referenceResolution: 1 } as never;
    const flipped = presentation.edit!.move(initial, 1, [-50, 80], style, context);
    expect(flipped.poleBase).toEqual([0, 0]);
    expect(flipped.size).toEqual([-50, 80]);
    const topology = presentation.edit!.describe(flipped, style, context);
    expect(topology.handles).toEqual([
      { index: 0, coordinate: [0, 0], role: 'pole-base', removable: false },
      { index: 1, coordinate: [-50, 80], role: 'size', removable: false }
    ]);
  });

  it('keeps p0 fixed for p1 edits and keeps the drag-start p1 fixed for p0 edits', () => {
    const presentation = rectangleFlagDefinition.presentation!;
    const initial = state('rectangle-flag');
    const movedSize = presentation.edit!.move(initial, 1, [150, 100], style, context);
    expect(movedSize).toEqual({ type: 'rectangle-flag', poleBase: [0, 0], size: [150, 100], referenceResolution: 1 });

    const movedBase = presentation.edit!.move(initial, 0, [20, -20], style, context);
    expect(movedBase).toEqual({ type: 'rectangle-flag', poleBase: [20, -20], size: [80, 100], referenceResolution: 1 });
    const handles = presentation.edit!.describe(movedBase, style, context).handles;
    expect(handles[1].coordinate).toEqual([100, 80]);
    expect(handles.every(({ removable }) => removable === false)).toBe(true);
  });

  it('bases successive EditSession move frames on the drag origin so p0 does not accumulate drift', async () => {
    const shapes = new ShapeRegistry(basicShapeDefinitions);
    const store = new ElementStore(shapes);
    const editStyle: ElementStyleState = { text: { text: 'A', padding: [0, 0, 0, 0] } };
    store.add({
      id: 'edit-flag',
      type: 'rectangle-flag',
      geometry: { type: 'rectangle-flag', poleBase: [0, 0], size: [100, 80], referenceResolution: 1 },
      style: editStyle,
      layerId: 'edit-layer',
      visible: true
    });
    const port = new FakeEditPort();
    const service = new DrawService({
      store,
      shapes,
      styles: new StyleService(store),
      coordinator: new InteractionCoordinator(),
      drawPort: {} as DrawInteractionPort,
      editPort: port,
      shapeProjection: identityShapeProjection,
      shapePresentation: createTestShapePresentation(),
      defaultStyle: () => editStyle
    });
    const session = service.edit('edit-flag');
    const poleBase = port.renders[0].anchors.find((anchor) => anchor.kind === 'control' && anchor.index === 0);
    if (poleBase?.kind !== 'control') throw new Error('Flag pole-base handle is unavailable');
    port.emit({ type: 'move-start', anchor: poleBase, coordinate: poleBase.coordinate });
    port.emit({ type: 'move', anchor: poleBase, coordinate: [20, 20] });
    port.emit({ type: 'move', anchor: poleBase, coordinate: [30, 30] });
    port.emit({ type: 'move-end', anchor: poleBase, coordinate: [30, 30] });

    const finalHandles = port.renders.at(-1)?.anchors.filter((anchor) => anchor.kind === 'control');
    expect(finalHandles?.find(({ index }) => index === 0)?.coordinate).toEqual([30, 30]);
    expect(finalHandles?.find(({ index }) => index === 1)?.coordinate).toEqual([100, -80]);
    session.finish();
    expect(store.get('edit-flag')?.geometry).toEqual({
      type: 'rectangle-flag',
      poleBase: [30, 30],
      size: [70, 110],
      referenceResolution: 1
    });
    await expect(session.finished).resolves.toMatchObject({ id: 'edit-flag' });
  });

  it('strictly validates flag state, structured style, native style and linework constraints', () => {
    expect(() => rectangleFlagDefinition.normalize({ type: 'rectangle-flag', poleBase: [0, 0], size: [0, 80], referenceResolution: 1 })).toThrow(
      'non-zero finite'
    );
    expect(() => rectangleFlagDefinition.normalize({ type: 'rectangle-flag', poleBase: [0, 0], size: [80, 0], referenceResolution: 1 })).toThrow(
      'positive finite'
    );
    expect(() => rectangleFlagDefinition.normalize({ type: 'rectangle-flag', poleBase: [0, 0], size: [80, 80] })).toThrow('referenceResolution');
    expect(() => rectangleFlagDefinition.normalize({ type: 'rectangle-flag', poleBase: [0, 0], size: [80, 80], referenceResolution: 1, extra: true })).toThrow(
      'Unknown Flag field'
    );

    expect(() => assertStructuredStyleSpec({ text: { text: 'Flag' }, flag: { sizeMode: 'screen' } })).not.toThrow();
    expect(() => assertStructuredStyleSpec({ text: { text: 'Flag' }, flag: { sizeMode: 'viewport' } })).toThrow(InvalidArgumentError);
    expect(() => assertStructuredStyleSpec({ text: { text: 'Flag' }, flag: { unknown: true } })).toThrow(InvalidArgumentError);
    expect(() => assertStyleShapeCompatibility({ text: { text: 'Flag' }, flag: { sizeMode: 'screen' } }, 'point')).toThrow('requires a flag shape type');
    expect(() =>
      assertStyleShapeCompatibility({ text: { text: 'Flag' }, linework: { tracks: [{ offset: 0, stroke: { width: 2 } }] } }, 'rectangle-flag')
    ).toThrow('does not provide a linework path contour');
    expect(() =>
      rectangleFlagDefinition.presentation!.validateStyle!({
        text: { text: 'Flag' },
        linework: { tracks: [{ offset: 0, stroke: { width: 2 } }] }
      })
    ).toThrow('does not provide a linework path contour');
    expect(() => rectangleFlagDefinition.presentation!.validateStyle!({ text: { text: 'Flag' }, callout: { sizeMode: 'screen' } })).toThrow(
      'Style callout requires shape type callout'
    );
    expect(() => rectangleFlagDefinition.presentation!.validateStyle!(createNativeStyleRef())).toThrow(UnsupportedOperationError);
    expect(() => rectangleFlagDefinition.presentation!.validateStyle!({ fill: { type: 'solid', color: '#fff' } })).toThrow('requires TextSpec.text');
    expect(() => rectangleFlagDefinition.presentation!.validateStyle!({ text: { text: 'Flag', placement: 'line' } })).toThrow('placement must be point');
    expect(() => rectangleFlagDefinition.presentation!.validateStyle!({ text: { text: 'Flag', backgroundFill: { type: 'solid', color: '#fff' } } })).toThrow(
      'top-level fill and strokes'
    );
  });
});
