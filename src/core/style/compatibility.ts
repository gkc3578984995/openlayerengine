import { InvalidArgumentError, UnsupportedOperationError } from '../errors.js';
import { shapePathContours, type FlagShapeType, type ShapePathContourKind, type ShapeType } from '../shape/types.js';
import { isNativeStyleRef, type ElementStyleState, type FlagSizeMode, type TextSpec } from './types.js';

/** 确认结构化样式与目标 Shape 的稳定语义相容。 @internal */
export function assertStyleShapeCompatibility(
  style: ElementStyleState,
  shapeType: ShapeType,
  pathContour: ShapePathContourKind | undefined = shapePathContours[shapeType]
): void {
  assertCalloutStyleShapeCompatibility(style, shapeType);
  assertFlagStyleShapeCompatibility(style, shapeType);
  assertLineworkStyleShapeCompatibility(style, shapeType, pathContour);
  if (shapeType === 'callout' && !isNativeStyleRef(style)) {
    void requireCalloutTextSpec(style);
    void requireCalloutSizeMode(style);
  }
  if (isFlagShapeType(shapeType) && !isNativeStyleRef(style)) {
    void requireFlagTextSpec(style);
    void requireFlagSizeMode(style);
  }
}

/** 确认路径线饰与 Shape 声明的最终路径轮廓一致。 @internal */
export function assertLineworkStyleShapeCompatibility(style: ElementStyleState, shapeType: ShapeType, pathContour: ShapePathContourKind | undefined): void {
  if (isNativeStyleRef(style) || style.linework === undefined) return;
  const contourKind = style.linework.contour?.kind ?? 'open';
  if (pathContour === undefined) throw new InvalidArgumentError(`Shape does not provide a linework path contour: ${shapeType}`);
  if (contourKind !== pathContour) throw new InvalidArgumentError(`${shapeType} linework requires a ${pathContour} contour policy`);
}

/** Callout 专属样式不能静默附着到其他 Shape。 @internal */
export function assertCalloutStyleShapeCompatibility(style: ElementStyleState, shapeType: ShapeType): void {
  if (isNativeStyleRef(style) || style.callout === undefined) return;
  if (shapeType !== 'callout') throw new InvalidArgumentError(`Style callout requires shape type callout, received: ${shapeType}`);
}

/** 旗帜专属样式不能静默附着到其他 Shape。 @internal */
export function assertFlagStyleShapeCompatibility(style: ElementStyleState, shapeType: ShapeType): void {
  if (isNativeStyleRef(style) || style.flag === undefined) return;
  if (!isFlagShapeType(shapeType)) throw new InvalidArgumentError(`Style flag requires a flag shape type, received: ${shapeType}`);
}

/** 返回已通过 Callout presentation 约束的文字样式。 @internal */
export function requireCalloutTextSpec(style: ElementStyleState): TextSpec {
  if (isNativeStyleRef(style)) throw new UnsupportedOperationError('Callout requires a structured style with text');
  if (style.text === undefined || typeof style.text.text !== 'string') throw new InvalidArgumentError('Callout style requires TextSpec.text');
  if (style.text.placement === 'line') throw new InvalidArgumentError('Callout text placement must be point');
  if ((style.text.offsetX ?? 0) !== 0 || (style.text.offsetY ?? 0) !== 0) throw new InvalidArgumentError('Callout text offsets must be zero');
  if ((style.text.rotation ?? 0) !== 0 || style.text.rotateWithView === true) throw new InvalidArgumentError('Callout text must remain screen-aligned');
  const scale = style.text.scale;
  if (scale !== undefined && (scale !== 1 || Array.isArray(scale))) throw new InvalidArgumentError('Callout text scale must remain 1');
  if (style.text.backgroundFill !== undefined || style.text.backgroundStroke !== undefined) {
    throw new InvalidArgumentError('Callout uses top-level fill and strokes instead of text background styles');
  }
  if (typeof style.text.fontSize === 'number' && (!Number.isFinite(style.text.fontSize) || style.text.fontSize <= 0)) {
    throw new InvalidArgumentError('Callout numeric text fontSize must be positive and finite');
  }
  if (style.text.padding !== undefined && (style.text.padding.length !== 4 || style.text.padding.some((value) => !Number.isFinite(value) || value < 0))) {
    throw new InvalidArgumentError('Callout text padding must contain four non-negative finite values');
  }
  return style.text;
}

/** 返回 Callout 使用的固定屏幕或随地图缩放模式。 @internal */
export function requireCalloutSizeMode(style: ElementStyleState): 'map' | 'screen' {
  if (isNativeStyleRef(style)) throw new UnsupportedOperationError('Callout requires a structured style with text');
  const mode = style.callout?.sizeMode ?? 'map';
  if (mode !== 'map' && mode !== 'screen') throw new InvalidArgumentError(`Unknown Callout size mode: ${String(mode)}`);
  return mode;
}

/** 返回已通过旗帜 presentation 约束的文字样式。 @internal */
export function requireFlagTextSpec(style: ElementStyleState): TextSpec {
  if (isNativeStyleRef(style)) throw new UnsupportedOperationError('Flag requires a structured style with text');
  if (style.text === undefined || typeof style.text.text !== 'string') throw new InvalidArgumentError('Flag style requires TextSpec.text');
  if (style.text.placement === 'line') throw new InvalidArgumentError('Flag text placement must be point');
  if ((style.text.offsetX ?? 0) !== 0 || (style.text.offsetY ?? 0) !== 0) throw new InvalidArgumentError('Flag text offsets must be zero');
  if ((style.text.rotation ?? 0) !== 0 || style.text.rotateWithView === true) throw new InvalidArgumentError('Flag text must remain screen-aligned');
  const scale = style.text.scale;
  if (scale !== undefined && (scale !== 1 || Array.isArray(scale))) throw new InvalidArgumentError('Flag text scale must remain 1');
  if (style.text.backgroundFill !== undefined || style.text.backgroundStroke !== undefined) {
    throw new InvalidArgumentError('Flag uses top-level fill and strokes instead of text background styles');
  }
  if (typeof style.text.fontSize === 'number' && (!Number.isFinite(style.text.fontSize) || style.text.fontSize <= 0)) {
    throw new InvalidArgumentError('Flag numeric text fontSize must be positive and finite');
  }
  if (style.text.padding !== undefined && (style.text.padding.length !== 4 || style.text.padding.some((value) => !Number.isFinite(value) || value < 0))) {
    throw new InvalidArgumentError('Flag text padding must contain four non-negative finite values');
  }
  return style.text;
}

/** 返回旗帜使用的固定屏幕或随地图缩放模式。 @internal */
export function requireFlagSizeMode(style: ElementStyleState): FlagSizeMode {
  if (isNativeStyleRef(style)) throw new UnsupportedOperationError('Flag requires a structured style with text');
  const mode = style.flag?.sizeMode ?? 'map';
  if (mode !== 'map' && mode !== 'screen') throw new InvalidArgumentError(`Unknown Flag size mode: ${String(mode)}`);
  return mode;
}

function isFlagShapeType(shapeType: ShapeType): shapeType is FlagShapeType {
  return shapeType === 'rectangle-flag' || shapeType === 'triangle-flag';
}
