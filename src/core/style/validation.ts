import type { Color } from '../common/types.js';
import { InvalidArgumentError } from '../errors.js';
import type {
  ArrowDecorationSpec,
  CalloutStyleSpec,
  CircleSymbolSpec,
  FlagStyleSpec,
  IconSymbolSpec,
  InlinePathTextPlacementSpec,
  InlinePathTextSpec,
  LineworkSpec,
  PathCapSpec,
  PathCasingSpec,
  PathDecorationSpec,
  PathGlyphPrimitiveSpec,
  PathGlyphSpec,
  PathGlyphStrokeSpec,
  PathTrackSpec,
  PatternFillSpec,
  SolidFillSpec,
  StrokeSpec,
  StylePatch,
  StyleSpec,
  TextSpec
} from './types.js';

const styleFields = new Set(['symbol', 'strokes', 'fill', 'text', 'decorations', 'linework', 'callout', 'flag', 'zIndex']);
const strokeFields = new Set(['color', 'width', 'lineDash', 'lineDashOffset', 'lineCap', 'lineJoin', 'miterLimit', 'fitPatternOnce']);
const pathTrackStrokeFields = new Set([...strokeFields].filter((field) => field !== 'fitPatternOnce'));
const circleFields = new Set(['type', 'radius', 'fill', 'stroke']);
const iconFields = new Set([
  'type',
  'src',
  'size',
  'color',
  'offset',
  'displacement',
  'scale',
  'rotation',
  'rotateWithView',
  'anchor',
  'anchorOrigin',
  'anchorXUnits',
  'anchorYUnits',
  'origin',
  'opacity',
  'crossOrigin'
]);
const solidFillFields = new Set(['type', 'color']);
const patternFillFields = new Set(['type', 'pattern', 'color', 'size', 'lineWidth', 'dotRadius', 'backgroundColor']);
const textFields = new Set([
  'text',
  'font',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fill',
  'stroke',
  'backgroundFill',
  'backgroundStroke',
  'padding',
  'maxWidth',
  'offsetX',
  'offsetY',
  'scale',
  'textAlign',
  'textBaseline',
  'rotation',
  'rotateWithView',
  'overflow',
  'placement',
  'maxAngle',
  'repeat',
  'justify',
  'keepUpright'
]);
const arrowFields = new Set(['type', 'placement', 'symbol', 'offset', 'spacing']);
const lineworkFields = new Set(['tracks', 'casing', 'caps', 'decorations', 'inlineText', 'contour']);
const pathTrackFields = new Set(['offset', 'stroke']);
const pathCasingFields = new Set(['color', 'type', 'width']);
const pathCapsFields = new Set(['start', 'end']);
const pathCapFields = new Set(['glyph']);
const pathGlyphFields = new Set(['primitives']);
const pathGlyphStrokeFields = new Set(['color', 'width', 'lineCap', 'lineJoin', 'miterLimit']);
const inlinePathTextFields = new Set([
  'text',
  'placement',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fill',
  'stroke',
  'backgroundFill',
  'backgroundPadding',
  'gapPadding'
]);
const calloutFields = new Set(['sizeMode']);
const flagFields = new Set(['sizeMode']);
const circleOnlyPatchFields = new Set(['radius', 'fill', 'stroke']);
const iconOnlyPatchFields = new Set([...iconFields].filter((field) => field !== 'type'));

/** 严格校验完整、可序列化的结构化样式。 */
export function assertStructuredStyleSpec(value: unknown): asserts value is StyleSpec {
  const style = record(value, 'Style');
  assertKnownFields(style, styleFields, 'Style');
  if (hasDefined(style, 'symbol')) assertSymbol(style.symbol, false);
  if (hasDefined(style, 'strokes')) assertStrokeArray(style.strokes, 'Style strokes');
  if (hasDefined(style, 'fill')) assertFill(style.fill, false);
  if (hasDefined(style, 'text')) assertText(style.text, false);
  if (hasDefined(style, 'decorations')) assertDecorations(style.decorations);
  if (hasDefined(style, 'linework')) {
    if (hasDefined(style, 'strokes') || hasDefined(style, 'decorations')) {
      throw new InvalidArgumentError('Style linework cannot be combined with top-level strokes or decorations');
    }
    assertLinework(style.linework);
  }
  if (hasDefined(style, 'callout')) assertCalloutStyle(style.callout, 'Style callout');
  if (hasDefined(style, 'flag')) assertFlagStyle(style.flag, 'Style flag');
  if (hasDefined(style, 'zIndex')) finiteNumber(style.zIndex, 'Style zIndex');
}

/** @internal StyleService 的补丁入口保持私有，仅复用同一套分支校验。 */
export function assertStructuredStylePatchData(value: unknown): asserts value is StylePatch {
  const patch = record(value, 'Style patch');
  assertKnownFields(patch, styleFields, 'Style patch');
  if (hasDefined(patch, 'symbol')) assertSymbol(patch.symbol, true);
  if (hasDefined(patch, 'strokes')) assertStrokeArray(patch.strokes, 'Style patch strokes');
  if (hasDefined(patch, 'fill')) assertFill(patch.fill, true);
  if (hasDefined(patch, 'text')) assertText(patch.text, true);
  if (hasDefined(patch, 'decorations')) assertDecorations(patch.decorations);
  if (hasDefined(patch, 'linework')) {
    if (hasDefined(patch, 'strokes') || hasDefined(patch, 'decorations')) {
      throw new InvalidArgumentError('Style linework patch cannot include top-level strokes or decorations');
    }
    assertLinework(patch.linework);
  }
  if (hasDefined(patch, 'callout')) assertCalloutStyle(patch.callout, 'Style callout patch');
  if (hasDefined(patch, 'flag')) assertFlagStyle(patch.flag, 'Style flag patch');
  if (hasDefined(patch, 'zIndex')) finiteNumber(patch.zIndex, 'Style patch zIndex');
}

function assertCalloutStyle(value: unknown, label: string): asserts value is CalloutStyleSpec {
  const callout = record(value, label);
  assertKnownFields(callout, calloutFields, label);
  if (hasDefined(callout, 'sizeMode')) oneOf(callout.sizeMode, ['map', 'screen'], `${label} sizeMode`);
}

function assertFlagStyle(value: unknown, label: string): asserts value is FlagStyleSpec {
  const flag = record(value, label);
  assertKnownFields(flag, flagFields, label);
  if (hasDefined(flag, 'sizeMode')) oneOf(flag.sizeMode, ['map', 'screen'], `${label} sizeMode`);
}

function assertSymbol(value: unknown, partial: boolean): asserts value is CircleSymbolSpec | IconSymbolSpec {
  const symbol = record(value, partial ? 'Style symbol patch' : 'Style symbol');
  const hasType = hasOwn(symbol, 'type');
  if (hasType && symbol.type === undefined) throw new InvalidArgumentError('Style symbol type cannot be deleted');
  if (hasType || !partial) {
    if (symbol.type === 'circle') return assertCircleSymbol(symbol, false);
    if (symbol.type === 'icon') return assertIconSymbol(symbol, false);
    throw new InvalidArgumentError(`Unknown style symbol type: ${String(symbol.type)}`);
  }

  const fields = new Set(Reflect.ownKeys(symbol).filter((key): key is string => typeof key === 'string'));
  const hasCircleField = [...circleOnlyPatchFields].some((key) => fields.has(key));
  const hasIconField = [...iconOnlyPatchFields].some((key) => fields.has(key));
  if (hasCircleField && hasIconField) throw new InvalidArgumentError('Style symbol patch mixes circle and icon fields');
  if (hasCircleField) assertCircleSymbol(symbol, true);
  else assertIconSymbol(symbol, true);
}

function assertCircleSymbol(symbol: Record<string, unknown>, partial: boolean): void {
  assertKnownFields(symbol, circleFields, partial ? 'Circle symbol patch' : 'Circle symbol');
  if (!partial && symbol.type !== 'circle') throw new InvalidArgumentError('Circle symbol requires type circle');
  if (!partial || hasDefined(symbol, 'radius')) nonNegativeFiniteNumber(symbol.radius, 'Circle symbol radius');
  if (hasDefined(symbol, 'fill')) assertFill(symbol.fill, partial);
  if (hasDefined(symbol, 'stroke')) assertStroke(symbol.stroke, partial, 'Circle symbol stroke');
}

function assertIconSymbol(symbol: Record<string, unknown>, partial: boolean): void {
  assertKnownFields(symbol, iconFields, partial ? 'Icon symbol patch' : 'Icon symbol');
  if (!partial && symbol.type !== 'icon') throw new InvalidArgumentError('Icon symbol requires type icon');
  if (!partial || hasDefined(symbol, 'src')) nonEmptyString(symbol.src, 'Icon symbol src');
  if (hasDefined(symbol, 'size')) tuple(symbol.size, 2, 'Icon symbol size');
  if (hasDefined(symbol, 'color')) assertColor(symbol.color, 'Icon symbol color');
  if (hasDefined(symbol, 'offset')) tuple(symbol.offset, 2, 'Icon symbol offset');
  if (hasDefined(symbol, 'displacement')) tuple(symbol.displacement, 2, 'Icon symbol displacement');
  if (hasDefined(symbol, 'scale')) assertScale(symbol.scale, 'Icon symbol scale');
  if (hasDefined(symbol, 'rotation')) finiteNumber(symbol.rotation, 'Icon symbol rotation');
  if (hasDefined(symbol, 'rotateWithView')) booleanValue(symbol.rotateWithView, 'Icon symbol rotateWithView');
  if (hasDefined(symbol, 'anchor')) tuple(symbol.anchor, 2, 'Icon symbol anchor');
  if (hasDefined(symbol, 'anchorOrigin')) oneOf(symbol.anchorOrigin, ['top-left', 'top-right', 'bottom-left', 'bottom-right'], 'Icon anchorOrigin');
  if (hasDefined(symbol, 'anchorXUnits')) oneOf(symbol.anchorXUnits, ['fraction', 'pixels'], 'Icon anchorXUnits');
  if (hasDefined(symbol, 'anchorYUnits')) oneOf(symbol.anchorYUnits, ['fraction', 'pixels'], 'Icon anchorYUnits');
  if (hasDefined(symbol, 'origin')) oneOf(symbol.origin, ['top-left', 'top-right', 'bottom-left', 'bottom-right'], 'Icon origin');
  if (hasDefined(symbol, 'opacity')) finiteNumber(symbol.opacity, 'Icon symbol opacity');
  if (hasDefined(symbol, 'crossOrigin') && symbol.crossOrigin !== null) stringValue(symbol.crossOrigin, 'Icon symbol crossOrigin');
}

function assertStrokeArray(value: unknown, label: string): asserts value is StrokeSpec[] {
  for (const stroke of denseArray(value, label)) assertStroke(stroke, false, label);
}

function assertStroke(value: unknown, _partial: boolean, label: string, fields = strokeFields): asserts value is StrokeSpec {
  const stroke = record(value, label);
  assertKnownFields(stroke, fields, label);
  if (hasDefined(stroke, 'color')) assertColor(stroke.color, `${label} color`);
  if (hasDefined(stroke, 'width')) nonNegativeFiniteNumber(stroke.width, `${label} width`);
  if (hasDefined(stroke, 'lineDash')) numberArray(stroke.lineDash, `${label} lineDash`);
  if (hasDefined(stroke, 'lineDashOffset')) finiteNumber(stroke.lineDashOffset, `${label} lineDashOffset`);
  if (hasDefined(stroke, 'lineCap')) oneOf(stroke.lineCap, ['butt', 'round', 'square'], `${label} lineCap`);
  if (hasDefined(stroke, 'lineJoin')) oneOf(stroke.lineJoin, ['bevel', 'round', 'miter'], `${label} lineJoin`);
  if (hasDefined(stroke, 'miterLimit')) nonNegativeFiniteNumber(stroke.miterLimit, `${label} miterLimit`);
  if (hasDefined(stroke, 'fitPatternOnce')) booleanValue(stroke.fitPatternOnce, `${label} fitPatternOnce`);
}

function assertFill(value: unknown, partial: boolean): asserts value is SolidFillSpec | PatternFillSpec {
  const fill = record(value, partial ? 'Fill patch' : 'Fill');
  const hasType = hasOwn(fill, 'type');
  if (hasType && fill.type === undefined) throw new InvalidArgumentError('Fill type cannot be deleted');
  if (hasType || !partial) {
    if (fill.type === 'solid') {
      assertKnownFields(fill, solidFillFields, 'Solid fill');
      if (!hasDefined(fill, 'color')) throw new InvalidArgumentError('Solid fill requires color');
      assertColor(fill.color, 'Solid fill color');
      return;
    }
    if (fill.type === 'pattern') {
      assertKnownFields(fill, patternFillFields, 'Pattern fill');
      if (!hasDefined(fill, 'pattern')) throw new InvalidArgumentError('Pattern fill requires pattern');
      assertPatternFields(fill);
      return;
    }
    throw new InvalidArgumentError(`Unknown fill type: ${String(fill.type)}`);
  }

  assertKnownFields(fill, new Set([...solidFillFields, ...patternFillFields].filter((field) => field !== 'type')), 'Fill patch');
  assertPatternFields(fill, true);
}

function assertPatternFields(fill: Record<string, unknown>, partial = false): void {
  if (!partial || hasDefined(fill, 'pattern')) oneOf(fill.pattern, ['diagonal', 'cross', 'dot', 'horizontal', 'vertical'], 'Pattern fill pattern');
  if (hasDefined(fill, 'color')) assertColor(fill.color, 'Pattern fill color');
  if (hasDefined(fill, 'size')) numberValue(fill.size, 'Pattern fill size');
  if (hasDefined(fill, 'lineWidth')) numberValue(fill.lineWidth, 'Pattern fill lineWidth');
  if (hasDefined(fill, 'dotRadius')) numberValue(fill.dotRadius, 'Pattern fill dotRadius');
  if (hasDefined(fill, 'backgroundColor')) assertColor(fill.backgroundColor, 'Pattern fill backgroundColor');
}

function assertText(value: unknown, partial: boolean): asserts value is TextSpec {
  const text = record(value, partial ? 'Text patch' : 'Text');
  assertKnownFields(text, textFields, partial ? 'Text patch' : 'Text');
  if (!partial || hasDefined(text, 'text')) stringValue(text.text, 'Text value');
  if (hasDefined(text, 'font')) stringValue(text.font, 'Text font');
  if (hasDefined(text, 'fontFamily')) stringValue(text.fontFamily, 'Text fontFamily');
  if (hasDefined(text, 'fontSize')) {
    if (typeof text.fontSize === 'number') finiteNumber(text.fontSize, 'Text fontSize');
    else stringValue(text.fontSize, 'Text fontSize');
  }
  if (hasDefined(text, 'fontWeight')) {
    if (typeof text.fontWeight === 'number') finiteNumber(text.fontWeight, 'Text fontWeight');
    else oneOf(text.fontWeight, ['normal', 'bold', 'bolder', 'lighter'], 'Text fontWeight');
  }
  if (hasDefined(text, 'fontStyle')) oneOf(text.fontStyle, ['normal', 'italic', 'oblique'], 'Text fontStyle');
  if (hasDefined(text, 'fill')) assertFill(text.fill, partial);
  if (hasDefined(text, 'stroke')) assertStroke(text.stroke, partial, 'Text stroke');
  if (hasDefined(text, 'backgroundFill')) assertFill(text.backgroundFill, partial);
  if (hasDefined(text, 'backgroundStroke')) assertStroke(text.backgroundStroke, partial, 'Text backgroundStroke');
  if (hasDefined(text, 'padding')) numberArray(text.padding, 'Text padding');
  if (hasDefined(text, 'maxWidth')) positiveFiniteNumber(text.maxWidth, 'Text maxWidth');
  if (hasDefined(text, 'offsetX')) finiteNumber(text.offsetX, 'Text offsetX');
  if (hasDefined(text, 'offsetY')) finiteNumber(text.offsetY, 'Text offsetY');
  if (hasDefined(text, 'scale')) assertScale(text.scale, 'Text scale');
  if (hasDefined(text, 'textAlign')) oneOf(text.textAlign, ['left', 'right', 'center', 'start', 'end'], 'Text textAlign');
  if (hasDefined(text, 'textBaseline')) oneOf(text.textBaseline, ['bottom', 'top', 'middle', 'alphabetic', 'hanging', 'ideographic'], 'Text textBaseline');
  if (hasDefined(text, 'rotation')) finiteNumber(text.rotation, 'Text rotation');
  if (hasDefined(text, 'rotateWithView')) booleanValue(text.rotateWithView, 'Text rotateWithView');
  if (hasDefined(text, 'overflow')) booleanValue(text.overflow, 'Text overflow');
  if (hasDefined(text, 'placement')) oneOf(text.placement, ['point', 'line'], 'Text placement');
  if (hasDefined(text, 'maxAngle')) finiteNumber(text.maxAngle, 'Text maxAngle');
  if (hasDefined(text, 'repeat')) finiteNumber(text.repeat, 'Text repeat');
  if (hasDefined(text, 'justify')) oneOf(text.justify, ['left', 'right', 'center'], 'Text justify');
  if (hasDefined(text, 'keepUpright')) booleanValue(text.keepUpright, 'Text keepUpright');
}

function assertDecorations(value: unknown): asserts value is ArrowDecorationSpec[] {
  for (const candidate of denseArray(value, 'Style decorations')) {
    const decoration = record(candidate, 'Arrow decoration');
    assertKnownFields(decoration, arrowFields, 'Arrow decoration');
    if (decoration.type !== 'arrow') throw new InvalidArgumentError('Arrow decoration requires type arrow');
    oneOf(decoration.placement, ['start', 'end', 'each-segment', 'repeat'], 'Arrow placement');
    if (hasDefined(decoration, 'symbol')) assertIconSymbol(record(decoration.symbol, 'Arrow symbol'), false);
    if (hasDefined(decoration, 'offset')) nonNegativeFiniteNumber(decoration.offset, 'Arrow offset');
    if (hasDefined(decoration, 'spacing')) positiveFiniteNumber(decoration.spacing, 'Arrow spacing');
  }
}

function assertLinework(value: unknown): asserts value is LineworkSpec {
  const linework = record(value, 'Style linework');
  assertKnownFields(linework, lineworkFields, 'Style linework');
  if (!hasDefined(linework, 'tracks')) throw new InvalidArgumentError('Style linework requires tracks');
  assertPathTracks(linework.tracks);

  const tracks = linework.tracks as PathTrackSpec[];
  let closed = false;
  if (hasDefined(linework, 'contour')) closed = assertPathContour(linework.contour);

  if (hasDefined(linework, 'casing')) {
    if (tracks.length === 0) throw new InvalidArgumentError('Style linework casing requires at least one track');
    assertPathCasing(linework.casing);
  }

  if (hasDefined(linework, 'caps')) {
    if (tracks.length !== 1) throw new InvalidArgumentError('Style linework caps require exactly one track');
    if (closed) throw new InvalidArgumentError('Closed style linework cannot contain caps');
    assertPathCaps(linework.caps);
  }

  let centerDecorationCount = 0;
  let hasDecorations = false;
  if (hasDefined(linework, 'decorations')) {
    const decorations = denseArray(linework.decorations, 'Style linework decorations');
    hasDecorations = decorations.length > 0;
    for (const decoration of decorations) {
      if (assertPathDecoration(decoration) === 'center') centerDecorationCount += 1;
    }
    if (centerDecorationCount > 1) throw new InvalidArgumentError('Style linework can contain at most one center decoration');
  }

  if (hasDefined(linework, 'inlineText')) {
    if (centerDecorationCount > 0) throw new InvalidArgumentError('Style linework inlineText cannot be combined with a center decoration');
    assertInlinePathText(linework.inlineText);
  }

  if (tracks.length === 0 && !hasDecorations && !hasDefined(linework, 'inlineText')) {
    throw new InvalidArgumentError('Style linework requires a track, decoration, or inlineText');
  }
}

function assertPathTracks(value: unknown): asserts value is PathTrackSpec[] {
  for (const candidate of denseArray(value, 'Style linework tracks')) {
    const track = record(candidate, 'Path track');
    assertKnownFields(track, pathTrackFields, 'Path track');
    if (!hasDefined(track, 'offset')) throw new InvalidArgumentError('Path track requires offset');
    if (!hasDefined(track, 'stroke')) throw new InvalidArgumentError('Path track requires stroke');
    finiteNumber(track.offset, 'Path track offset');
    assertStroke(track.stroke, false, 'Path track stroke', pathTrackStrokeFields);
    const stroke = track.stroke as Record<string, unknown>;
    if (hasDefined(stroke, 'color')) assertPathColor(stroke.color, 'Path track stroke color');
  }
}

function assertPathCasing(value: unknown): asserts value is PathCasingSpec {
  const casing = record(value, 'Path casing');
  assertKnownFields(casing, pathCasingFields, 'Path casing');
  if (!hasDefined(casing, 'color')) throw new InvalidArgumentError('Path casing requires color');
  if (!hasDefined(casing, 'type')) throw new InvalidArgumentError('Path casing requires type');
  if (!hasDefined(casing, 'width')) throw new InvalidArgumentError('Path casing requires width');
  assertPathColor(casing.color, 'Path casing color');
  oneOf(casing.type, ['inner', 'outer', 'center'], 'Path casing type');
  positiveFiniteNumber(casing.width, 'Path casing width');
}

function assertPathCaps(value: unknown): void {
  const caps = record(value, 'Path caps');
  assertKnownFields(caps, pathCapsFields, 'Path caps');
  if (hasDefined(caps, 'start')) assertPathCap(caps.start, 'Path start cap');
  if (hasDefined(caps, 'end')) assertPathCap(caps.end, 'Path end cap');
}

function assertPathCap(value: unknown, label: string): asserts value is PathCapSpec {
  const cap = record(value, label);
  assertKnownFields(cap, pathCapFields, label);
  if (!hasDefined(cap, 'glyph')) throw new InvalidArgumentError(`${label} requires glyph`);
  assertPathGlyph(cap.glyph);
}

function assertPathDecoration(value: unknown): PathDecorationSpec['placement']['kind'] {
  const decoration = record(value, 'Path decoration');
  const placement = record(decoration.placement, 'Path decoration placement');

  if (placement.kind === 'repeat') {
    assertKnownFields(decoration, new Set(['placement', 'sequence', 'cutoutPadding']), 'Repeated path decoration');
    assertKnownFields(placement, new Set(['kind', 'spacing', 'phase']), 'Repeated path decoration placement');
    if (!hasDefined(placement, 'spacing')) throw new InvalidArgumentError('Repeated path decoration requires spacing');
    positiveFiniteNumber(placement.spacing, 'Repeated path decoration spacing');
    if (hasDefined(placement, 'phase')) finiteNumber(placement.phase, 'Repeated path decoration phase');
    const sequence = denseArray(decoration.sequence, 'Repeated path decoration glyph sequence');
    if (sequence.length === 0) {
      throw new InvalidArgumentError('Repeated path decoration requires a non-empty glyph sequence');
    }
    for (const glyph of sequence) assertPathGlyph(glyph);
    if (hasDefined(decoration, 'cutoutPadding')) nonNegativeFiniteNumber(decoration.cutoutPadding, 'Repeated path decoration cutoutPadding');
    return 'repeat';
  }

  if (placement.kind === 'center') {
    assertKnownFields(decoration, new Set(['placement', 'glyph', 'cutoutPadding']), 'Center path decoration');
    assertKnownFields(placement, new Set(['kind']), 'Center path decoration placement');
    if (!hasDefined(decoration, 'glyph')) throw new InvalidArgumentError('Center path decoration requires glyph');
    assertPathGlyph(decoration.glyph);
    if (hasDefined(decoration, 'cutoutPadding')) nonNegativeFiniteNumber(decoration.cutoutPadding, 'Center path decoration cutoutPadding');
    return 'center';
  }

  throw new InvalidArgumentError(`Unknown path decoration placement: ${String(placement.kind)}`);
}

function assertPathGlyph(value: unknown, active = new WeakSet<object>()): asserts value is PathGlyphSpec {
  const glyph = record(value, 'Path glyph');
  if (active.has(glyph)) throw new InvalidArgumentError('Path glyph primitives cannot be circular');
  assertKnownFields(glyph, pathGlyphFields, 'Path glyph');
  const primitives = denseArray(glyph.primitives, 'Path glyph primitives');
  if (primitives.length === 0) {
    throw new InvalidArgumentError('Path glyph requires a non-empty primitives array');
  }

  active.add(glyph);
  try {
    for (const primitive of primitives) assertPathGlyphPrimitive(primitive, active);
  } finally {
    active.delete(glyph);
  }
}

function assertPathGlyphPrimitive(value: unknown, active: WeakSet<object>): asserts value is PathGlyphPrimitiveSpec {
  const primitive = record(value, 'Path glyph primitive');
  if (primitive.type === 'segment') {
    assertKnownFields(primitive, new Set(['type', 'from', 'to', 'stroke']), 'Path segment primitive');
    if (!hasDefined(primitive, 'from') || !hasDefined(primitive, 'to') || !hasDefined(primitive, 'stroke')) {
      throw new InvalidArgumentError('Path segment primitive requires from, to, and stroke');
    }
    tuple(primitive.from, 2, 'Path segment primitive from');
    tuple(primitive.to, 2, 'Path segment primitive to');
    assertPathGlyphStroke(primitive.stroke, 'Path segment primitive stroke');
    return;
  }

  if (primitive.type === 'circle') {
    assertKnownFields(primitive, new Set(['type', 'center', 'radius', 'fill', 'stroke']), 'Path circle primitive');
    if (!hasDefined(primitive, 'center') || !hasDefined(primitive, 'radius')) {
      throw new InvalidArgumentError('Path circle primitive requires center and radius');
    }
    tuple(primitive.center, 2, 'Path circle primitive center');
    positiveFiniteNumber(primitive.radius, 'Path circle primitive radius');
    assertPathPrimitivePaint(primitive, 'Path circle primitive');
    return;
  }

  if (primitive.type === 'polygon') {
    assertKnownFields(primitive, new Set(['type', 'points', 'fill', 'stroke']), 'Path polygon primitive');
    const points = denseArray(primitive.points, 'Path polygon primitive points');
    if (points.length < 3) {
      throw new InvalidArgumentError('Path polygon primitive requires at least three points');
    }
    for (const point of points) tuple(point, 2, 'Path polygon primitive point');
    assertPathPrimitivePaint(primitive, 'Path polygon primitive');
    return;
  }

  if (primitive.type === 'group') {
    assertKnownFields(primitive, new Set(['type', 'primitives']), 'Path group primitive');
    const primitives = denseArray(primitive.primitives, 'Path group primitive primitives');
    if (primitives.length === 0) {
      throw new InvalidArgumentError('Path group primitive requires a non-empty primitives array');
    }
    if (active.has(primitive)) throw new InvalidArgumentError('Path glyph primitives cannot be circular');
    active.add(primitive);
    try {
      for (const child of primitives) assertPathGlyphPrimitive(child, active);
    } finally {
      active.delete(primitive);
    }
    return;
  }

  throw new InvalidArgumentError(`Unknown path glyph primitive type: ${String(primitive.type)}`);
}

function assertPathPrimitivePaint(primitive: Record<string, unknown>, label: string): void {
  if (!hasDefined(primitive, 'fill') && !hasDefined(primitive, 'stroke')) {
    throw new InvalidArgumentError(`${label} requires fill or stroke`);
  }
  if (hasDefined(primitive, 'fill')) assertSolidPathFill(primitive.fill, `${label} fill`);
  if (hasDefined(primitive, 'stroke')) assertPathGlyphStroke(primitive.stroke, `${label} stroke`);
}

function assertSolidPathFill(value: unknown, label: string): asserts value is SolidFillSpec {
  const fill = record(value, label);
  assertKnownFields(fill, solidFillFields, label);
  if (fill.type !== 'solid' || !hasDefined(fill, 'color')) throw new InvalidArgumentError(`${label} requires a solid color`);
  assertPathColor(fill.color, `${label} color`);
}

function assertPathGlyphStroke(value: unknown, label: string): asserts value is PathGlyphStrokeSpec {
  const stroke = record(value, label);
  assertKnownFields(stroke, pathGlyphStrokeFields, label);
  if (hasDefined(stroke, 'color')) assertPathColor(stroke.color, `${label} color`);
  if (hasDefined(stroke, 'width')) nonNegativeFiniteNumber(stroke.width, `${label} width`);
  if (hasDefined(stroke, 'lineCap')) oneOf(stroke.lineCap, ['butt', 'round', 'square'], `${label} lineCap`);
  if (hasDefined(stroke, 'lineJoin')) oneOf(stroke.lineJoin, ['bevel', 'round', 'miter'], `${label} lineJoin`);
  if (hasDefined(stroke, 'miterLimit')) nonNegativeFiniteNumber(stroke.miterLimit, `${label} miterLimit`);
}

function assertInlinePathText(value: unknown): asserts value is InlinePathTextSpec {
  const text = record(value, 'Path inlineText');
  assertKnownFields(text, inlinePathTextFields, 'Path inlineText');
  if (!hasDefined(text, 'text')) throw new InvalidArgumentError('Path inlineText requires text');
  nonBlankString(text.text, 'Path inlineText value');
  if (hasDefined(text, 'placement')) assertInlinePathTextPlacement(text.placement);
  if (!hasDefined(text, 'fontFamily')) throw new InvalidArgumentError('Path inlineText requires fontFamily');
  nonEmptyString(text.fontFamily, 'Path inlineText fontFamily');
  if (!hasDefined(text, 'fontSize')) throw new InvalidArgumentError('Path inlineText requires fontSize');
  positiveFiniteNumber(text.fontSize, 'Path inlineText fontSize');
  if (!hasDefined(text, 'fontWeight')) throw new InvalidArgumentError('Path inlineText requires fontWeight');
  if (typeof text.fontWeight === 'number') finiteNumber(text.fontWeight, 'Path inlineText fontWeight');
  else oneOf(text.fontWeight, ['normal', 'bold'], 'Path inlineText fontWeight');
  if (!hasDefined(text, 'fontStyle')) throw new InvalidArgumentError('Path inlineText requires fontStyle');
  oneOf(text.fontStyle, ['normal', 'italic'], 'Path inlineText fontStyle');
  if (!hasDefined(text, 'fill')) throw new InvalidArgumentError('Path inlineText requires fill');
  assertSolidPathFill(text.fill, 'Path inlineText fill');
  if (hasDefined(text, 'stroke')) assertPathGlyphStroke(text.stroke, 'Path inlineText stroke');
  if (hasDefined(text, 'backgroundFill')) assertSolidPathFill(text.backgroundFill, 'Path inlineText backgroundFill');
  if (hasDefined(text, 'backgroundPadding')) {
    if (!hasDefined(text, 'backgroundFill')) throw new InvalidArgumentError('Path inlineText backgroundPadding requires backgroundFill');
    nonNegativeFiniteNumber(text.backgroundPadding, 'Path inlineText backgroundPadding');
  }
  if (!hasDefined(text, 'gapPadding')) throw new InvalidArgumentError('Path inlineText requires gapPadding');
  nonNegativeFiniteNumber(text.gapPadding, 'Path inlineText gapPadding');
}

function assertInlinePathTextPlacement(value: unknown): asserts value is InlinePathTextPlacementSpec {
  const placement = record(value, 'Path inlineText placement');
  if (placement.kind === 'center') {
    assertKnownFields(placement, new Set(['kind']), 'Centered path inlineText placement');
    return;
  }
  if (placement.kind === 'repeat') {
    assertKnownFields(placement, new Set(['kind', 'spacing', 'phase']), 'Repeated path inlineText placement');
    if (!hasDefined(placement, 'spacing')) throw new InvalidArgumentError('Repeated path inlineText placement requires spacing');
    positiveFiniteNumber(placement.spacing, 'Repeated path inlineText spacing');
    if (hasDefined(placement, 'phase')) finiteNumber(placement.phase, 'Repeated path inlineText phase');
    return;
  }
  throw new InvalidArgumentError(`Unknown path inlineText placement: ${String(placement.kind)}`);
}

function assertPathContour(value: unknown): boolean {
  const contour = record(value, 'Path contour policy');
  if (contour.kind === 'open') {
    assertKnownFields(contour, new Set(['kind']), 'Open path contour policy');
    return false;
  }
  if (contour.kind === 'closed') {
    assertKnownFields(contour, new Set(['kind', 'rings', 'seam']), 'Closed path contour policy');
    oneOf(contour.rings, ['outer'], 'Closed path contour rings');
    oneOf(contour.seam, ['preserve-spacing'], 'Closed path contour seam');
    return true;
  }
  throw new InvalidArgumentError(`Unknown path contour kind: ${String(contour.kind)}`);
}

function assertScale(value: unknown, label: string): void {
  if (typeof value === 'number') finiteNumber(value, label);
  else tuple(value, 2, label);
}

function assertColor(value: unknown, label: string): asserts value is Color {
  if (typeof value === 'string') return;
  const components = denseArray(value, label);
  if ((components.length !== 3 && components.length !== 4) || !components.every((component) => typeof component === 'number' && Number.isFinite(component))) {
    throw new InvalidArgumentError(`${label} must be a color string or numeric tuple`);
  }
}

function assertPathColor(value: unknown, label: string): asserts value is Color {
  assertColor(value, label);
  if (typeof value === 'string' && value.trim().length === 0) throw new InvalidArgumentError(`${label} must not be blank`);
}

function tuple(value: unknown, length: number, label: string): asserts value is number[] {
  const values = denseArray(value, label);
  if (values.length !== length || !values.every((item) => typeof item === 'number' && Number.isFinite(item))) {
    throw new InvalidArgumentError(`${label} must contain ${length} finite numbers`);
  }
}

function numberArray(value: unknown, label: string): asserts value is number[] {
  const values = denseArray(value, label);
  if (!values.every((item) => typeof item === 'number' && Number.isFinite(item))) {
    throw new InvalidArgumentError(`${label} must be an array of finite numbers`);
  }
}

function denseArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    throw new InvalidArgumentError(`${label} must be a plain array`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (key === 'length') continue;
    if (typeof key !== 'string') throw new InvalidArgumentError(`${label} cannot contain symbol properties`);
    const index = Number(key);
    if (!Number.isSafeInteger(index) || index < 0 || index >= value.length || String(index) !== key) {
      throw new InvalidArgumentError(`${label} cannot contain non-index properties`);
    }
  }
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (descriptor === undefined || !('value' in descriptor)) throw new InvalidArgumentError(`${label} must be a dense data array`);
  }
  return value;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!isPlainObject(value)) throw new InvalidArgumentError(`${label} must be a plain object`);
  return value as Record<string, unknown>;
}

function isPlainObject(value: unknown): value is object {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertKnownFields(recordValue: Record<string, unknown>, fields: ReadonlySet<string>, label: string): void {
  for (const key of Reflect.ownKeys(recordValue)) {
    if (typeof key !== 'string' || !fields.has(key)) throw new InvalidArgumentError(`Unknown ${label} field: ${String(key)}`);
  }
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function hasDefined(value: Record<string, unknown>, key: string): boolean {
  return hasOwn(value, key) && value[key] !== undefined;
}

function finiteNumber(value: unknown, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new InvalidArgumentError(`${label} must be a finite number`);
}

function nonNegativeFiniteNumber(value: unknown, label: string): asserts value is number {
  finiteNumber(value, label);
  if (value < 0) throw new InvalidArgumentError(`${label} must not be negative`);
}

function positiveFiniteNumber(value: unknown, label: string): asserts value is number {
  finiteNumber(value, label);
  if (value <= 0) throw new InvalidArgumentError(`${label} must be greater than zero`);
}

function numberValue(value: unknown, label: string): asserts value is number {
  if (typeof value !== 'number') throw new InvalidArgumentError(`${label} must be a number`);
}

function stringValue(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string') throw new InvalidArgumentError(`${label} must be a string`);
}

function nonEmptyString(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) throw new InvalidArgumentError(`${label} must be a non-empty string`);
}

function nonBlankString(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new InvalidArgumentError(`${label} must be a non-blank string`);
}

function booleanValue(value: unknown, label: string): asserts value is boolean {
  if (typeof value !== 'boolean') throw new InvalidArgumentError(`${label} must be a boolean`);
}

function oneOf(value: unknown, allowed: readonly string[], label: string): asserts value is string {
  if (typeof value !== 'string' || !allowed.includes(value)) throw new InvalidArgumentError(`${label} is invalid`);
}
