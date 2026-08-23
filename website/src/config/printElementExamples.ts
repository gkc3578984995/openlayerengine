import { lineStyles, shapeTypes, stylePresets } from '@vrsim/earth-engine-ol';
import type { PatternFillSpec, ShapeInput, ShapeType, StyleSpec, TextSpec } from '@vrsim/earth-engine-ol';
import { createShapeExampleInput, shapeExamples, type ShapeExample } from './shapeExamples';

export const PRINT_CATALOG_MODULE = 'print-demo-catalog';
export const PRINT_NATIVE_MODULE = 'print-demo-native';
export const PRINT_IMAGE_ELEMENT_COUNT = 2;
export const PRINT_STRUCTURED_ELEMENT_COUNT = shapeTypes.length + PRINT_IMAGE_ELEMENT_COUNT;
export const PRINT_AUTOMATIC_LEGEND_EXCLUDED_SHAPE_TYPES = Object.freeze(['callout', 'rectangle-flag', 'triangle-flag'] as const);
const automaticLegendExcludedShapeTypes = new Set<ShapeType>(PRINT_AUTOMATIC_LEGEND_EXCLUDED_SHAPE_TYPES);
export const PRINT_AUTOMATIC_LEGEND_ITEM_COUNT =
  shapeTypes.filter((shapeType) => !automaticLegendExcludedShapeTypes.has(shapeType)).length + PRINT_IMAGE_ELEMENT_COUNT;

export const PRINT_SPRITE_ICON_SOURCE =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="96" height="48" viewBox="0 0 96 48"%3E%3Cpath d="M24 2C13 2 5 10 5 21c0 15 19 25 19 25s19-10 19-25C43 10 35 2 24 2z" fill="%231677ff" stroke="white" stroke-width="3"/%3E%3Ccircle cx="24" cy="20" r="7" fill="white"/%3E%3Cg transform="translate(48 0)"%3E%3Cpath d="M24 2C13 2 5 10 5 21c0 15 19 25 19 25s19-10 19-25C43 10 35 2 24 2z" fill="%23fa8c16" stroke="white" stroke-width="3"/%3E%3Ccircle cx="24" cy="20" r="7" fill="white"/%3E%3C/g%3E%3C/svg%3E';

export interface PrintElementExample {
  readonly id: string;
  readonly label: string;
  readonly shapeType: ShapeType;
  readonly role: 'shape' | 'image';
  readonly geometry: ShapeInput;
  readonly style: StyleSpec;
}

type PatternName = PatternFillSpec['pattern'];

const columns = 5;
const columnGap = 36_000;
const rowGap = 28_000;
const shapeScale = 4_800;
const palette = ['#2563eb', '#0891b2', '#16a34a', '#7c3aed', '#ea580c'] as const;
const patternByShape: Partial<Record<ShapeType, PatternName>> = {
  polygon: 'diagonal',
  circle: 'cross',
  ellipse: 'dot',
  sector: 'horizontal',
  'lune-polygon': 'vertical'
};

export function createPrintElementExamples(center: readonly [number, number]): readonly PrintElementExample[] {
  const shapes = shapeExamples.map((example, index): PrintElementExample => {
    const origin = gridOrigin(center, index);
    return {
      id: `print-shape-${example.type}`,
      label: example.label,
      shapeType: example.type,
      role: 'shape',
      geometry: geometryFor(example.type, origin),
      style: styleFor(example, index)
    };
  });

  const iconDefault = stylePresets['icon-default'];
  const images: readonly PrintElementExample[] = [
    {
      id: 'print-image-builtin',
      label: '内置图片图标',
      shapeType: 'point',
      role: 'image',
      geometry: { type: 'point', controlPoints: [gridOrigin(center, shapeTypes.length)] },
      style: { ...iconDefault, text: labelStyle('内置图片') }
    },
    {
      id: 'print-image-sprite',
      label: '雪碧图片图标',
      shapeType: 'point',
      role: 'image',
      geometry: { type: 'point', controlPoints: [gridOrigin(center, shapeTypes.length + 1)] },
      style: {
        symbol: {
          type: 'icon',
          src: PRINT_SPRITE_ICON_SOURCE,
          size: [48, 48],
          color: [255, 255, 255, 1],
          offset: [48, 0],
          displacement: [5, -3],
          scale: [0.92, 0.86],
          rotation: 7,
          rotateWithView: false,
          anchor: [0.5, 1],
          anchorOrigin: 'top-left',
          anchorXUnits: 'fraction',
          anchorYUnits: 'fraction',
          origin: 'top-left',
          opacity: 0.94,
          crossOrigin: null
        },
        text: labelStyle('雪碧图裁剪')
      }
    }
  ];

  return Object.freeze([...shapes, ...images]);
}

function gridOrigin(center: readonly [number, number], index: number): [number, number] {
  const column = index % columns;
  const row = Math.floor(index / columns);
  return [center[0] + (column - 2) * columnGap, center[1] + (2 - row) * rowGap];
}

function geometryFor(type: ShapeType, origin: readonly [number, number]): ShapeInput {
  if (type === 'callout') {
    return {
      type,
      anchor: [origin[0] - 8_000, origin[1] - 6_500],
      center: origin,
      size: [108, 50]
    };
  }
  if (type === 'rectangle-flag' || type === 'triangle-flag') {
    return {
      type,
      poleBase: origin,
      size: [type === 'rectangle-flag' ? 84 : -84, 72]
    };
  }
  return createShapeExampleInput(type, origin, shapeScale);
}

function styleFor(example: ShapeExample, index: number): StyleSpec {
  const color = palette[index % palette.length] ?? palette[0];
  if (example.type === 'point') {
    return {
      symbol: {
        type: 'circle',
        radius: 9,
        fill: { type: 'pattern', pattern: 'dot', color, size: 8, dotRadius: 2, backgroundColor: '#ffffff' },
        stroke: { color: '#ffffff', width: 2 }
      },
      text: labelStyle(example.label),
      zIndex: 30
    };
  }
  if (example.type === 'polyline') {
    return {
      strokes: [
        { color: '#ffffff', width: 8, lineCap: 'round', lineJoin: 'round' },
        { color, width: 4, lineDash: [14, 8], lineDashOffset: 3, lineCap: 'round', lineJoin: 'miter', miterLimit: 8, fitPatternOnce: true }
      ],
      decorations: [
        { type: 'arrow', placement: 'start' },
        { type: 'arrow', placement: 'end' },
        { type: 'arrow', placement: 'each-segment' }
      ],
      text: labelStyle(example.label),
      zIndex: 20
    };
  }
  if (example.type === 'lune-polyline') {
    return {
      strokes: [{ color, width: 4, lineCap: 'round', lineJoin: 'round' }],
      decorations: [{ type: 'arrow', placement: 'repeat', offset: 12, spacing: 72 }],
      text: labelStyle(example.label),
      zIndex: 20
    };
  }
  if (example.type === 'curve-polyline') {
    return {
      ...lineStyles.polyline({
        color,
        tracks: { mode: 'single', pattern: 'dashed', width: 2.5 },
        casing: { color: '#fef3c7', type: 'outer', width: 2.5 },
        caps: { start: 'bar', end: 'arrow' },
        decoration: {
          type: 'inline-text',
          text: '供水管线 · 曲线',
          style: { fontSize: 11, fontWeight: 'bold', color: '#0f172a', outline: { color: '#ffffff', width: 3 }, background: { color: '#ffffff' } }
        }
      }),
      zIndex: 20
    };
  }
  if (example.type === 'callout') {
    return {
      callout: { sizeMode: 'screen' },
      strokes: [{ color, width: 2.5, lineJoin: 'round' }],
      fill: { type: 'solid', color: colorWithAlpha(color, 0.15) },
      text: {
        text: 'Callout\n文本标注框',
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: 11,
        fontWeight: 600,
        fill: { type: 'solid', color: '#0f172a' },
        stroke: { color: '#ffffff', width: 3 },
        maxWidth: 90,
        padding: [7, 9, 7, 9],
        offsetY: 0,
        overflow: true
      },
      zIndex: 40
    };
  }
  if (example.type === 'rectangle-flag' || example.type === 'triangle-flag') {
    return {
      flag: { sizeMode: 'screen' },
      strokes: [{ color, width: 2.5, lineJoin: 'round' }],
      fill: { type: 'solid', color: colorWithAlpha(color, 0.15) },
      text: {
        text: example.type === 'rectangle-flag' ? '矩形旗自动换行与省略' : '三角旗负宽向左',
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: 11,
        fontWeight: 600,
        fill: { type: 'solid', color: '#0f172a' },
        stroke: { color: '#ffffff', width: 3 },
        padding: [6, 8, 6, 8]
      },
      zIndex: 40
    };
  }

  if (example.type === 'sector') {
    return {
      ...lineStyles.polygon({
        color,
        tracks: { mode: 'double', patterns: ['solid', 'dashed'], width: 2.25 },
        casing: { color: '#fef3c7', type: 'outer', width: 2 },
        decoration: { type: 'center-dot-pair', repeatSpacingPx: 56 }
      }),
      fill: { type: 'pattern', pattern: 'horizontal', color, size: 12, lineWidth: 2, backgroundColor: colorWithAlpha(color, 0.1) },
      text: labelStyle(example.label),
      zIndex: 10 + index
    };
  }

  const pattern = patternByShape[example.type];
  return {
    strokes: [
      { color: '#ffffff', width: 6, lineJoin: 'round' },
      { color, width: 3, lineJoin: 'round' }
    ],
    fill:
      pattern === undefined
        ? { type: 'solid', color: colorWithAlpha(color, 0.2) }
        : { type: 'pattern', pattern, color, size: 12, lineWidth: 2, dotRadius: 2.5, backgroundColor: colorWithAlpha(color, 0.1) },
    text:
      example.type === 'assemble-polygon'
        ? {
            ...labelStyle(example.label),
            backgroundFill: { type: 'pattern', pattern: 'horizontal', color: '#2563eb', size: 10, lineWidth: 1.5, backgroundColor: '#ffffff' }
          }
        : labelStyle(example.label),
    zIndex: 10 + index
  };
}

function labelStyle(text: string): TextSpec {
  return {
    text,
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: 11,
    fontWeight: 600,
    fill: { type: 'solid', color: '#0f172a' },
    stroke: { color: '#ffffff', width: 3 },
    backgroundFill: { type: 'solid', color: 'rgba(255, 255, 255, 0.88)' },
    backgroundStroke: { color: 'rgba(148, 163, 184, 0.7)', width: 1 },
    padding: [2, 4, 2, 4],
    offsetY: 18,
    overflow: true
  };
}

function colorWithAlpha(color: string, alpha: number): string {
  const value = Number.parseInt(color.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}
