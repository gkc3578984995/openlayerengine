import { InvalidArgumentError } from '../../../core/errors.js';
import type {
  InlinePathTextSpec,
  LineworkSpec,
  PathCapSpec,
  PathDecorationSpec,
  PathGlyphPrimitiveSpec,
  PathGlyphSpec,
  PathGlyphStrokeSpec,
  PathTrackSpec,
  PathTrackStrokeSpec
} from '../../../core/style/types.js';

/** 为 Callout presentation 派生一份同比缩放的 Linework，不改写业务 StyleSpec。 */
export function scaleLineworkSpec(spec: LineworkSpec, visualScale: number): LineworkSpec {
  if (visualScale === 1) return spec;
  if (!Number.isFinite(visualScale) || visualScale <= 0) throw new InvalidArgumentError('Linework visual scale must be positive and finite');
  return {
    ...spec,
    tracks: spec.tracks.map((track) => scaleTrack(track, visualScale)),
    ...(spec.casing === undefined ? {} : { casing: { ...spec.casing, width: scaleValue(spec.casing.width, visualScale) } }),
    ...(spec.caps === undefined
      ? {}
      : {
          caps: {
            ...(spec.caps.start === undefined ? {} : { start: scaleCap(spec.caps.start, visualScale) }),
            ...(spec.caps.end === undefined ? {} : { end: scaleCap(spec.caps.end, visualScale) })
          }
        }),
    ...(spec.decorations === undefined ? {} : { decorations: spec.decorations.map((decoration) => scaleDecoration(decoration, visualScale)) }),
    ...(spec.inlineText === undefined ? {} : { inlineText: scaleInlineText(spec.inlineText, visualScale) })
  };
}

function scaleTrack(track: PathTrackSpec, visualScale: number): PathTrackSpec {
  return {
    offset: scaleValue(track.offset, visualScale),
    stroke: scaleTrackStroke(track.stroke, visualScale)
  };
}

function scaleTrackStroke(stroke: PathTrackStrokeSpec, visualScale: number): PathTrackStrokeSpec {
  return {
    ...stroke,
    ...(stroke.width === undefined ? {} : { width: scaleValue(stroke.width, visualScale) }),
    ...(stroke.lineDash === undefined ? {} : { lineDash: stroke.lineDash.map((value) => scaleValue(value, visualScale)) }),
    ...(stroke.lineDashOffset === undefined ? {} : { lineDashOffset: scaleValue(stroke.lineDashOffset, visualScale) })
  };
}

function scaleGlyphStroke(stroke: PathGlyphStrokeSpec, visualScale: number): PathGlyphStrokeSpec {
  return {
    ...stroke,
    ...(stroke.width === undefined ? {} : { width: scaleValue(stroke.width, visualScale) })
  };
}

function scaleCap(cap: PathCapSpec, visualScale: number): PathCapSpec {
  return { glyph: scaleGlyph(cap.glyph, visualScale) };
}

function scaleGlyph(glyph: PathGlyphSpec, visualScale: number): PathGlyphSpec {
  return { primitives: glyph.primitives.map((primitive) => scalePrimitive(primitive, visualScale)) };
}

function scalePrimitive(primitive: PathGlyphPrimitiveSpec, visualScale: number): PathGlyphPrimitiveSpec {
  if (primitive.type === 'group') {
    return { type: 'group', primitives: primitive.primitives.map((child) => scalePrimitive(child, visualScale)) };
  }
  if (primitive.type === 'segment') {
    return {
      ...primitive,
      from: scalePair(primitive.from, visualScale),
      to: scalePair(primitive.to, visualScale),
      stroke: scaleGlyphStroke(primitive.stroke, visualScale)
    };
  }
  if (primitive.type === 'circle') {
    return {
      ...primitive,
      center: scalePair(primitive.center, visualScale),
      radius: scaleValue(primitive.radius, visualScale),
      ...(primitive.stroke === undefined ? {} : { stroke: scaleGlyphStroke(primitive.stroke, visualScale) })
    };
  }
  return {
    ...primitive,
    points: primitive.points.map((point) => scalePair(point, visualScale)),
    ...(primitive.stroke === undefined ? {} : { stroke: scaleGlyphStroke(primitive.stroke, visualScale) })
  };
}

function scaleDecoration(decoration: PathDecorationSpec, visualScale: number): PathDecorationSpec {
  if (decoration.placement.kind === 'center') {
    const centered = decoration as Extract<PathDecorationSpec, { placement: { kind: 'center' } }>;
    return {
      placement: { kind: 'center' },
      glyph: scaleGlyph(centered.glyph, visualScale),
      ...(centered.cutoutPadding === undefined ? {} : { cutoutPadding: scaleValue(centered.cutoutPadding, visualScale) })
    };
  }
  const repeated = decoration as Extract<PathDecorationSpec, { placement: { kind: 'repeat' } }>;
  return {
    placement: {
      kind: 'repeat',
      spacing: scaleValue(repeated.placement.spacing, visualScale),
      ...(repeated.placement.phase === undefined ? {} : { phase: scaleValue(repeated.placement.phase, visualScale) })
    },
    sequence: repeated.sequence.map((glyph) => scaleGlyph(glyph, visualScale)),
    ...(repeated.cutoutPadding === undefined ? {} : { cutoutPadding: scaleValue(repeated.cutoutPadding, visualScale) })
  };
}

function scaleInlineText(text: InlinePathTextSpec, visualScale: number): InlinePathTextSpec {
  const placement = text.placement;
  return {
    ...text,
    fontSize: scaleValue(text.fontSize, visualScale),
    ...(placement?.kind !== 'repeat'
      ? {}
      : {
          placement: {
            kind: 'repeat',
            spacing: scaleValue(placement.spacing, visualScale),
            ...(placement.phase === undefined ? {} : { phase: scaleValue(placement.phase, visualScale) })
          }
        }),
    ...(text.stroke === undefined ? {} : { stroke: scaleGlyphStroke(text.stroke, visualScale) }),
    ...(text.backgroundPadding === undefined ? {} : { backgroundPadding: scaleValue(text.backgroundPadding, visualScale) }),
    gapPadding: scaleValue(text.gapPadding, visualScale)
  };
}

function scalePair(pair: [number, number], visualScale: number): [number, number] {
  return [scaleValue(pair[0], visualScale), scaleValue(pair[1], visualScale)];
}

function scaleValue(value: number, visualScale: number): number {
  const scaled = value * visualScale;
  if (!Number.isFinite(scaled)) throw new InvalidArgumentError('Linework visual scale exceeds the finite numeric range');
  return scaled;
}
