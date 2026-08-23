import type { Coordinate, Pixel } from '../../core/common/types.js';
import { InvalidArgumentError } from '../../core/errors.js';
import type {
  ControlPointHandle,
  ControlPointTopology,
  FlagShapeType,
  PresentationGeometryCollectionState,
  RenderGeometryState,
  RenderTextLabel,
  ShapeCapability,
  ShapeDefinition,
  ShapePresentationContext,
  ShapePresentationResult,
  ShapeState
} from '../../core/shape/types.js';
import { assertStyleShapeCompatibility, requireFlagSizeMode, requireFlagTextSpec } from '../../core/style/compatibility.js';
import type { ElementStyleState, StyleSpec, TextSpec } from '../../core/style/types.js';
import { cloneCoordinate, getOwnDataValue, getPlainDataRecord, immutableSet, normalizeCoordinate, normalizeCoordinateArray } from './definition.js';
import { builtinShapeLegendProfile } from './legend.js';
import { createShapeTextMetrics, fitTextWithEllipsis } from './textLayout.js';

const minimumFlagWidth = 8;
const minimumPoleHeight = 16;

interface ParsedFlag<T extends FlagShapeType> {
  readonly type: T;
  readonly poleBase: Coordinate;
  readonly size?: readonly [signedWidthPx: number, poleHeightPx: number];
  readonly referenceResolution?: number;
  readonly drawPoint?: Coordinate;
}

interface FlagPixels {
  readonly base: Pixel;
  readonly top: Pixel;
  readonly outerTop: Pixel;
  readonly faceBottom: Pixel;
  readonly outerBottom: Pixel;
  readonly tip: Pixel;
  readonly width: number;
  readonly poleHeight: number;
  readonly faceHeight: number;
}

/** 内置矩形旗与三角旗共享同一份两点绘制、编辑和 View-dependent 呈现语义。 */
export const flagDefinitions = Object.freeze([createFlagDefinition('rectangle-flag'), createFlagDefinition('triangle-flag')] as const);

function createFlagDefinition<T extends FlagShapeType>(type: T): ShapeDefinition<ShapeState<T>> {
  const normalize = (input: unknown): ShapeState<T> => normalizeFlag(input, type);
  return Object.freeze({
    type,
    capabilities: immutableSet<ShapeCapability>(['draw', 'edit', 'translate']),
    legend: builtinShapeLegendProfile(type),
    controlPointPolicy: Object.freeze({ previewMin: 2, completeMin: 2, completeMax: 2, autoFinish: 2 }),
    presentation: Object.freeze({
      viewDependent: true,
      materialize: (input: unknown, context: ShapePresentationContext, referenceState?: Readonly<ShapeState<T>>) =>
        materializeFlag(input, type, context, referenceState),
      validateStyle: (style: ElementStyleState) => {
        assertStyleShapeCompatibility(style, type);
        void requireFlagTextSpec(style);
        void requireFlagSizeMode(style);
      },
      present: (state: ShapeState<T>, style: ElementStyleState, context: ShapePresentationContext) => presentFlag(state, type, style, context),
      edit: Object.freeze({
        describe: (state: ShapeState<T>, style: ElementStyleState, context: ShapePresentationContext) => describeFlag(state, type, style, context),
        move: (state: ShapeState<T>, index: number, coordinate: Coordinate, style: ElementStyleState, context: ShapePresentationContext) =>
          moveFlagHandle(state, type, index, coordinate, style, context)
      })
    }),
    createDraft: (controlPoints: readonly Coordinate[]) => createFlagDraft(controlPoints, type),
    normalize,
    clone: normalize,
    translate: (state: ShapeState<T>, x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new InvalidArgumentError('Flag translation must use finite offsets');
      const normalized = normalize(state);
      return freezeFlag(type, translateCoordinate(normalized.poleBase, x, y), normalized.size[0], normalized.size[1], normalized.referenceResolution);
    },
    isComplete: (state: ShapeState<T>) => {
      normalize(state);
      return true;
    },
    tryComplete: (state: ShapeState<T>) => ({ status: 'complete' as const, state: normalize(state) }),
    toRenderGeometry: (state: ShapeState<T>): RenderGeometryState => {
      const normalized = normalize(state);
      const sizePoint = createCanonicalSizePoint(normalized);
      return Object.freeze({
        type: 'polyline',
        coordinates: Object.freeze([Object.freeze(cloneCoordinate(normalized.poleBase)), Object.freeze(sizePoint)])
      });
    }
  });
}

function createFlagDraft<T extends FlagShapeType>(controlPoints: readonly Coordinate[], type: T): ShapeState<T> | undefined {
  const points = normalizeCoordinateArray(controlPoints, `${type} control points`);
  if (points.length < 2) return undefined;
  if (points.length > 2) throw new InvalidArgumentError(`${type} accepts exactly two draw points`);
  requireUniformDimension(points[0], points[1]);
  return Object.freeze({
    type,
    poleBase: Object.freeze(cloneCoordinate(points[0])),
    drawPoint: Object.freeze(cloneCoordinate(points[1]))
  }) as unknown as ShapeState<T>;
}

function normalizeFlag<T extends FlagShapeType>(input: unknown, type: T): ShapeState<T> {
  const parsed = parseFlag(input, type, false);
  if (parsed.size === undefined || parsed.referenceResolution === undefined) {
    throw new InvalidArgumentError('Flag referenceResolution must be a positive finite number');
  }
  return freezeFlag(type, parsed.poleBase, parsed.size[0], parsed.size[1], parsed.referenceResolution);
}

function materializeFlag<T extends FlagShapeType>(
  input: unknown,
  type: T,
  context: ShapePresentationContext,
  referenceState?: Readonly<ShapeState<T>>
): ShapeState<T> {
  const parsed = parseFlag(input, type, true);
  let referenceResolution = parsed.referenceResolution;
  let fallbackWidthSign: -1 | 1 = 1;
  if (referenceState !== undefined) {
    const referenceRecord = getPlainDataRecord(referenceState, 'Flag reference state');
    const referenceType = getOwnDataValue(referenceRecord, 'type', 'Flag reference state type');
    if (referenceType === type) {
      const previous = normalizeFlag(referenceState, type);
      referenceResolution ??= previous.referenceResolution;
      fallbackWidthSign = previous.size[0] < 0 ? -1 : 1;
    }
  }
  const currentResolution = requirePositiveResolution(context.getResolution(), 'Current View resolution');
  referenceResolution ??= currentResolution;

  if (parsed.drawPoint !== undefined) {
    const basePixel = context.toPixel(parsed.poleBase);
    const pointPixel = context.toPixel(parsed.drawPoint);
    const visualScale = referenceResolution / currentResolution;
    if (!Number.isFinite(visualScale) || visualScale <= 0) throw new InvalidArgumentError('Flag visual scale must be positive and finite');
    const rawWidth = (pointPixel[0] - basePixel[0]) / visualScale;
    const rawHeight = (basePixel[1] - pointPixel[1]) / visualScale;
    const width = clampSignedLength(rawWidth, minimumFlagWidth, fallbackWidthSign);
    const height = Math.max(minimumPoleHeight, rawHeight);
    if (!Number.isFinite(height)) throw new InvalidArgumentError('Flag draw size exceeds the finite numeric range');
    return freezeFlag(type, parsed.poleBase, width, height, referenceResolution);
  }

  if (parsed.size === undefined) throw new InvalidArgumentError('Flag size must contain signed width and pole height');
  return freezeFlag(type, parsed.poleBase, parsed.size[0], parsed.size[1], referenceResolution);
}

function parseFlag<T extends FlagShapeType>(input: unknown, type: T, allowDraft: boolean): ParsedFlag<T> {
  const record = getPlainDataRecord(input, 'Flag state');
  if (getOwnDataValue(record, 'type', 'Flag type') !== type) throw new InvalidArgumentError(`Expected shape type ${type}`);
  const draft = allowDraft && Object.prototype.hasOwnProperty.call(record, 'drawPoint');
  const allowed = draft ? new Set(['type', 'poleBase', 'drawPoint']) : new Set(['type', 'poleBase', 'size', 'referenceResolution']);
  for (const key of Reflect.ownKeys(record)) {
    if (typeof key !== 'string' || !allowed.has(key)) throw new InvalidArgumentError(`Unknown Flag field: ${String(key)}`);
  }
  const poleBase = normalizeCoordinate(getOwnDataValue(record, 'poleBase', 'Flag poleBase'), 'Flag poleBase');
  if (draft) {
    const drawPoint = normalizeCoordinate(getOwnDataValue(record, 'drawPoint', 'Flag draw point'), 'Flag draw point');
    requireUniformDimension(poleBase, drawPoint);
    return Object.freeze({ type, poleBase, drawPoint });
  }

  const [width, height] = readFlagSize(getOwnDataValue(record, 'size', 'Flag size'));
  if (typeof width !== 'number' || !Number.isFinite(width) || width === 0) {
    throw new InvalidArgumentError('Flag width must be a non-zero finite CSS pixel value');
  }
  if (typeof height !== 'number' || !Number.isFinite(height) || height <= 0) {
    throw new InvalidArgumentError('Flag pole height must be a positive finite CSS pixel value');
  }
  const referenceResolution = Object.prototype.hasOwnProperty.call(record, 'referenceResolution')
    ? requirePositiveResolution(getOwnDataValue(record, 'referenceResolution', 'Flag referenceResolution'), 'Flag referenceResolution')
    : undefined;
  return Object.freeze({
    type,
    poleBase,
    size: Object.freeze([width, height] as const),
    ...(referenceResolution === undefined ? {} : { referenceResolution })
  });
}

function presentFlag<T extends FlagShapeType>(
  input: ShapeState<T>,
  type: T,
  style: ElementStyleState,
  context: ShapePresentationContext
): ShapePresentationResult<ShapeState<T>> {
  const state = normalizeFlag(input, type);
  const text = requireFlagTextSpec(style);
  const visualScale = flagVisualScale(state, style, context);
  const pixels = deriveFlagPixels(state, visualScale, context);
  const facePixels =
    type === 'rectangle-flag'
      ? [pixels.top, pixels.outerTop, pixels.outerBottom, pixels.faceBottom, pixels.top]
      : [pixels.top, pixels.tip, pixels.faceBottom, pixels.top];
  const faceRing = Object.freeze(facePixels.map((pixel) => Object.freeze(context.toCoordinate(pixel, state.poleBase))));
  const poleCoordinates = Object.freeze([pixels.base, pixels.top].map((pixel) => Object.freeze(context.toCoordinate(pixel, state.poleBase))));
  const face: RenderGeometryState = Object.freeze({ type: 'polygon', coordinates: Object.freeze([faceRing]) });
  const pole: RenderGeometryState = Object.freeze({ type: 'polyline', coordinates: poleCoordinates });
  const label = layoutFlagText(type, pixels, style as StyleSpec, text, visualScale, state.poleBase, context);
  const geometry: PresentationGeometryCollectionState = Object.freeze({
    type: 'geometry-collection',
    children: Object.freeze([face, pole]),
    label
  });
  const left = Math.min(pixels.base[0], pixels.base[0] + pixels.width);
  const right = Math.max(pixels.base[0], pixels.base[0] + pixels.width);
  const selectionPixels: Pixel[] = [
    [left, pixels.top[1]],
    [right, pixels.top[1]],
    [right, pixels.base[1]],
    [left, pixels.base[1]],
    [left, pixels.top[1]]
  ];
  const selectionRing = Object.freeze(selectionPixels.map((pixel) => Object.freeze(context.toCoordinate(pixel, state.poleBase))));
  const selectionGeometry: RenderGeometryState = Object.freeze({ type: 'polygon', coordinates: Object.freeze([selectionRing]) });
  return Object.freeze({ state, geometry, selectionGeometry });
}

function layoutFlagText(
  type: FlagShapeType,
  pixels: FlagPixels,
  style: StyleSpec,
  text: TextSpec,
  visualScale: number,
  template: Coordinate,
  context: ShapePresentationContext
): RenderTextLabel {
  const { lineHeight, padding, measure } = createShapeTextMetrics(text, context, 'Flag');
  const frameInset = Math.max(
    0,
    ...(style.strokes ?? []).map((stroke) => {
      const width = stroke.width ?? 1;
      return Number.isFinite(width) ? width / 2 : 0;
    })
  );
  const textStrokeWidth = text.stroke?.width ?? (text.stroke === undefined ? 0 : 1);
  const inset = frameInset + (Number.isFinite(textStrokeWidth) ? Math.max(0, textStrokeWidth / 2) : 0);
  const safeWidth = Math.abs(pixels.width / visualScale) * (type === 'triangle-flag' ? 0.5 : 1);
  const safeHeight = (pixels.faceHeight / visualScale) * (type === 'triangle-flag' ? 0.5 : 1);
  const availableWidth = Math.min(Math.max(0, safeWidth - padding[1] - padding[3] - inset * 2), text.maxWidth ?? Number.POSITIVE_INFINITY);
  const availableHeight = Math.max(0, safeHeight - padding[0] - padding[2] - inset * 2);
  const fitted = fitTextWithEllipsis(text.text, availableWidth, availableHeight, lineHeight, measure);
  const centerPixel: Pixel = [pixels.base[0] + pixels.width * (type === 'triangle-flag' ? 0.25 : 0.5), pixels.top[1] + pixels.faceHeight / 2];
  return Object.freeze({ coordinate: Object.freeze(context.toCoordinate(centerPixel, template)), text: fitted, visualScale });
}

function describeFlag<T extends FlagShapeType>(
  input: ShapeState<T>,
  type: T,
  style: ElementStyleState,
  context: ShapePresentationContext
): ControlPointTopology {
  const state = normalizeFlag(input, type);
  const pixels = deriveFlagPixels(state, flagVisualScale(state, style, context), context);
  const handles: readonly ControlPointHandle[] = Object.freeze([
    handle(0, state.poleBase, 'pole-base'),
    handle(1, context.toCoordinate([pixels.base[0] + pixels.width, pixels.top[1]], state.poleBase), 'size')
  ]);
  return Object.freeze({ handles, insertions: Object.freeze([]) });
}

function moveFlagHandle<T extends FlagShapeType>(
  input: ShapeState<T>,
  type: T,
  index: number,
  coordinate: Coordinate,
  style: ElementStyleState,
  context: ShapePresentationContext
): ShapeState<T> {
  if (!Number.isSafeInteger(index) || index < 0 || index > 1) throw new InvalidArgumentError(`Flag control-point index is out of range: ${index}`);
  const state = normalizeFlag(input, type);
  const pointer = matchPointerDimension(normalizeCoordinate(coordinate, 'Flag edit coordinate'), state.poleBase);
  const visualScale = flagVisualScale(state, style, context);
  const current = deriveFlagPixels(state, visualScale, context);
  const pointerPixel = context.toPixel(pointer);
  const currentSign = state.size[0] < 0 ? -1 : 1;

  if (index === 1) {
    const width = clampSignedLength(pointerPixel[0] - current.base[0], minimumFlagWidth * visualScale, currentSign);
    const height = Math.max(minimumPoleHeight * visualScale, current.base[1] - pointerPixel[1]);
    if (!Number.isFinite(height)) throw new InvalidArgumentError('Flag edit size exceeds the finite numeric range');
    return freezeFlag(type, state.poleBase, width / visualScale, height / visualScale, state.referenceResolution);
  }

  const fixedSizePoint: Pixel = [current.base[0] + current.width, current.top[1]];
  const width = clampSignedLength(fixedSizePoint[0] - pointerPixel[0], minimumFlagWidth * visualScale, currentSign);
  const height = Math.max(minimumPoleHeight * visualScale, pointerPixel[1] - fixedSizePoint[1]);
  if (!Number.isFinite(height)) throw new InvalidArgumentError('Flag edit size exceeds the finite numeric range');
  const nextBasePixel: Pixel = [fixedSizePoint[0] - width, fixedSizePoint[1] + height];
  const nextBase = matchPointerDimension(context.toCoordinate(nextBasePixel, state.poleBase), state.poleBase);
  return freezeFlag(type, nextBase, width / visualScale, height / visualScale, state.referenceResolution);
}

function deriveFlagPixels(state: ShapeState<FlagShapeType>, visualScale: number, context: ShapePresentationContext): FlagPixels {
  const base = context.toPixel(state.poleBase);
  const width = scaledSignedLength(state.size[0], visualScale);
  const poleHeight = scaledPositiveLength(state.size[1], visualScale);
  const faceHeight = poleHeight / 2;
  if (!Number.isFinite(faceHeight) || faceHeight <= 0) throw new InvalidArgumentError('Flag display size exceeds the finite numeric range');
  const top: Pixel = [base[0], base[1] - poleHeight];
  const outerTop: Pixel = [base[0] + width, top[1]];
  const faceBottom: Pixel = [base[0], top[1] + faceHeight];
  const outerBottom: Pixel = [base[0] + width, top[1] + faceHeight];
  const tip: Pixel = [base[0] + width, top[1] + faceHeight / 2];
  if (![...base, ...top, ...outerTop, ...faceBottom, ...outerBottom, ...tip].every(Number.isFinite)) {
    throw new InvalidArgumentError('Flag presentation exceeds the finite numeric range');
  }
  return Object.freeze({ base, top, outerTop, faceBottom, outerBottom, tip, width, poleHeight, faceHeight });
}

function flagVisualScale(state: ShapeState<FlagShapeType>, style: ElementStyleState, context: ShapePresentationContext): number {
  if (requireFlagSizeMode(style) === 'screen') return 1;
  const currentResolution = requirePositiveResolution(context.getResolution(), 'Current View resolution');
  const visualScale = state.referenceResolution / currentResolution;
  if (!Number.isFinite(visualScale) || visualScale <= 0) throw new InvalidArgumentError('Flag visual scale must be positive and finite');
  return visualScale;
}

function createCanonicalSizePoint(state: ShapeState<FlagShapeType>): Coordinate {
  const x = state.poleBase[0] + state.size[0] * state.referenceResolution;
  const y = state.poleBase[1] + state.size[1] * state.referenceResolution;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new InvalidArgumentError('Flag canonical size point exceeds the finite numeric range');
  return Object.freeze(state.poleBase.length === 3 ? [x, y, state.poleBase[2]] : [x, y]);
}

function freezeFlag<T extends FlagShapeType>(type: T, poleBase: Coordinate, width: number, height: number, referenceResolution: number): ShapeState<T> {
  return Object.freeze({
    type,
    poleBase: Object.freeze(cloneCoordinate(poleBase)),
    size: Object.freeze([width, height]),
    referenceResolution
  }) as ShapeState<T>;
}

function readFlagSize(input: unknown): readonly [unknown, unknown] {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
    throw new InvalidArgumentError('Flag size must contain signed width and pole height');
  }
  const descriptors = Object.getOwnPropertyDescriptors(input);
  const keys = Reflect.ownKeys(descriptors);
  if (
    input.length !== 2 ||
    keys.length !== 3 ||
    !keys.includes('0') ||
    !keys.includes('1') ||
    !keys.includes('length') ||
    !('value' in descriptors['0']) ||
    !('value' in descriptors['1'])
  ) {
    throw new InvalidArgumentError('Flag size must contain signed width and pole height');
  }
  return [descriptors['0'].value, descriptors['1'].value];
}

function handle(index: number, coordinate: Coordinate, role: string): ControlPointHandle {
  return Object.freeze({ index, coordinate: Object.freeze(cloneCoordinate(coordinate)), role, removable: false });
}

function clampSignedLength(value: number, minimumMagnitude: number, fallbackSign: -1 | 1): number {
  if (!Number.isFinite(value) || !Number.isFinite(minimumMagnitude) || minimumMagnitude <= 0) {
    throw new InvalidArgumentError('Flag size exceeds the finite numeric range');
  }
  const sign = value < 0 ? -1 : value > 0 ? 1 : fallbackSign;
  return sign * Math.max(Math.abs(value), minimumMagnitude);
}

function scaledSignedLength(length: number, visualScale: number): number {
  const scaled = length * visualScale;
  if (!Number.isFinite(scaled) || scaled === 0) throw new InvalidArgumentError('Flag display size exceeds the finite numeric range');
  return scaled;
}

function scaledPositiveLength(length: number, visualScale: number): number {
  const scaled = length * visualScale;
  if (!Number.isFinite(scaled) || scaled <= 0) throw new InvalidArgumentError('Flag display size exceeds the finite numeric range');
  return scaled;
}

function requirePositiveResolution(input: unknown, label: string): number {
  if (typeof input !== 'number' || !Number.isFinite(input) || input <= 0) throw new InvalidArgumentError(`${label} must be a positive finite number`);
  return input;
}

function translateCoordinate(coordinate: Coordinate, x: number, y: number): Coordinate {
  const nextX = coordinate[0] + x;
  const nextY = coordinate[1] + y;
  if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) throw new InvalidArgumentError('Flag translation exceeds the finite numeric range');
  return coordinate.length === 3 ? [nextX, nextY, coordinate[2]] : [nextX, nextY];
}

function requireUniformDimension(left: Coordinate, right: Coordinate): void {
  if (left.length !== right.length) throw new InvalidArgumentError('Flag draw points must use the same coordinate dimension');
}

function matchPointerDimension(pointer: Coordinate, template: Coordinate): Coordinate {
  if (pointer.length === template.length) return pointer;
  if (pointer.length === 2 && template.length === 3) return [pointer[0], pointer[1], template[2]];
  throw new InvalidArgumentError('Flag edit coordinate dimension is incompatible with the edited state');
}
