import { InvalidArgumentError } from '../../core/errors.js';
import type { ShapePresentationContext } from '../../core/shape/types.js';
import type { TextSpec } from '../../core/style/types.js';

const defaultPadding = Object.freeze([8, 12, 8, 12] as const);

export interface ShapeTextMetrics {
  readonly font: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly padding: readonly [number, number, number, number];
  readonly measure: (value: string) => number;
}

/** Callout 与旗帜共用同一套字体、padding 和降级测量语义。 */
export function createShapeTextMetrics(text: TextSpec, context: ShapePresentationContext, label: string): ShapeTextMetrics {
  const font = composeFont(text);
  const fontSize = fontPixelSize(text, font);
  const measuredHeight = context.measureTextHeight(font);
  const lineHeight = Number.isFinite(measuredHeight) && measuredHeight > 0 ? measuredHeight : Math.max(1, fontSize * 1.2);
  const padding = normalizePadding(text.padding, label);
  const measure = (value: string): number => safeTextWidth(context.measureTextWidth(font, value), value, fontSize);
  return Object.freeze({ font, fontSize, lineHeight, padding, measure });
}

/** 按单词和 Unicode grapheme 换行，避免把组合字符拆开。 */
export function wrapText(input: string, maxWidth: number, measure: (text: string) => number): string[] {
  const normalized = input.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  const lines: string[] = [];
  for (const paragraph of normalized.split('\n')) {
    const tokens = wordTokens(paragraph);
    let current = '';
    for (const token of tokens) {
      const candidate = current + token;
      if (measure(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current.length > 0) lines.push(current.trimEnd());
      current = '';
      const remainder = token.trimStart();
      if (remainder.length === 0) continue;
      if (measure(remainder) <= maxWidth) {
        current = remainder;
        continue;
      }
      for (const grapheme of splitGraphemes(remainder)) {
        const next = current + grapheme;
        if (current.length > 0 && measure(next) > maxWidth) {
          lines.push(current);
          current = grapheme;
        } else {
          current = next;
        }
      }
    }
    lines.push(current.trimEnd());
  }
  return lines.length === 0 ? [''] : lines;
}

/** 把超出固定矩形的尾部折叠为省略号；连省略号都放不下时不显示文字。 */
export function fitTextWithEllipsis(input: string, maxWidth: number, maxHeight: number, lineHeight: number, measure: (text: string) => number): string {
  if (!(maxWidth > 0) || !(maxHeight >= lineHeight) || !Number.isFinite(maxWidth) || !Number.isFinite(maxHeight)) return '';
  const maximumLines = Math.floor(maxHeight / lineHeight);
  if (maximumLines < 1) return '';
  const lines = wrapText(input, maxWidth, measure);
  const overwideLine = lines.findIndex((line) => measure(line) > maxWidth);
  if (lines.length <= maximumLines && overwideLine < 0) return lines.join('\n');
  if (measure('…') > maxWidth) return '';

  const visible = lines.slice(0, maximumLines);
  const ellipsisIndex = overwideLine >= 0 && overwideLine < maximumLines ? overwideLine : maximumLines - 1;
  visible.length = ellipsisIndex + 1;
  const graphemes = splitGraphemes(visible[ellipsisIndex].trimEnd());
  while (graphemes.length > 0 && measure(`${graphemes.join('')}…`) > maxWidth) graphemes.pop();
  visible[ellipsisIndex] = `${graphemes.join('')}…`;
  return visible.join('\n');
}

export function splitGraphemes(value: string): string[] {
  const Segmenter = (Intl as typeof Intl & { Segmenter?: new (...args: never[]) => { segment(input: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Segmenter !== undefined) {
    const segmenter = new Segmenter(undefined as never, { granularity: 'grapheme' } as never);
    return [...segmenter.segment(value)].map(({ segment }) => segment);
  }
  return Array.from(value);
}

function composeFont(text: TextSpec): string {
  const split = text.fontFamily !== undefined || text.fontSize !== undefined || text.fontWeight !== undefined || text.fontStyle !== undefined;
  if (!split && text.font !== undefined && text.font.trim().length > 0) return text.font;
  const fontStyle = text.fontStyle ?? 'normal';
  const fontWeight = text.fontWeight ?? 'normal';
  const fontSize = typeof text.fontSize === 'number' ? `${text.fontSize}px` : (text.fontSize ?? '10px');
  const fontFamily = text.fontFamily ?? 'sans-serif';
  return `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
}

function fontPixelSize(text: TextSpec, font: string): number {
  if (typeof text.fontSize === 'number' && Number.isFinite(text.fontSize) && text.fontSize > 0) return text.fontSize;
  const source = typeof text.fontSize === 'string' ? text.fontSize : font;
  const match = /(?:^|\s)(\d+(?:\.\d+)?)px(?:\s|\/|$)/i.exec(source);
  const parsed = match === null ? Number.NaN : Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
}

function normalizePadding(input: readonly number[] | undefined, label: string): readonly [number, number, number, number] {
  if (input === undefined) return defaultPadding;
  if (input.length !== 4 || input.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new InvalidArgumentError(`${label} text padding must contain four non-negative finite values`);
  }
  return Object.freeze([input[0], input[1], input[2], input[3]]);
}

function wordTokens(value: string): string[] {
  if (value.length === 0) return [];
  const segments = value.match(
    /\s+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu
  );
  return segments ?? splitGraphemes(value);
}

function safeTextWidth(measured: number, value: string, fontSize: number): number {
  if (Number.isFinite(measured) && measured >= 0) return measured;
  return splitGraphemes(value).reduce((sum, grapheme) => sum + (/\s/u.test(grapheme) ? fontSize * 0.35 : fontSize), 0);
}
