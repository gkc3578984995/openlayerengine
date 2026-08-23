import Feature from 'ol/Feature.js';
import type Geometry from 'ol/geom/Geometry.js';
import ImageState from 'ol/ImageState.js';
import { toContext } from 'ol/render.js';
import Icon from 'ol/style/Icon.js';
import type ImageStyle from 'ol/style/Image.js';
import type Style from 'ol/style/Style.js';
import type Text from 'ol/style/Text.js';
import type { Color, Coordinate } from '../../core/common/types.js';
import { InvalidArgumentError, ObjectDisposedError, PrintError } from '../../core/errors.js';
import { createCorsTaintedCanvasError, sanitizePrintSourceId, type PrintResourceDescriptor } from '../../core/print/PrintResourceSource.js';
import type { PrintLegendItem, PrintLegendResult, PrintLegendSymbolSpec, PrintStructuredLegendSymbol } from '../../core/print/types.js';
import type { ShapeRegistry } from '../../core/shape/ShapeRegistry.js';
import type { PresentationGeometryState, RenderGeometryState } from '../../core/shape/types.js';
import type { IconSymbolSpec } from '../../core/style/types.js';
import { projectRenderGeometry } from './GeometryCodec.js';
import { createFramePresentationContext } from './ShapePresentationAdapter.js';
import { IsolatedCanvasIcon } from './style/IsolatedCanvasIcon.js';
import type { StyleCompiler } from './style/StyleCompiler.js';

export interface PrintLegendGraphicLoadOptions {
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  readonly pixelRatio?: number;
}

export type PrintStructuredLegendGraphicResolver = (symbol: Readonly<PrintLegendSymbolSpec>) => CanvasImageSource | undefined;

export interface PrintStructuredLegendGraphicResources {
  readonly resolve: PrintStructuredLegendGraphicResolver;
  readonly resourceDescriptors: readonly Readonly<PrintResourceDescriptor>[];
  destroy(): void;
}

interface StructuredLegendResource {
  readonly symbol: Readonly<PrintStructuredLegendSymbol>;
  readonly descriptors: readonly Readonly<PrintResourceDescriptor>[];
  readonly icons: readonly Readonly<IsolatedIconSpec>[];
}

interface IsolatedIconSpec {
  readonly src: string;
  readonly crossOrigin?: string | null;
}

interface AlphaBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const outputSize = Object.freeze([64, 32] as const);
const stagingSizes = Object.freeze([Object.freeze([192, 96] as const), Object.freeze([384, 192] as const), Object.freeze([512, 256] as const)]);
const sampleSize = Object.freeze([48, 18] as const);
const maximumIconPixels = 16_000_000;
const maximumStagingDimension = 4096;
const maximumStagingPixels = 8_388_608;
const edgeGuardCssPixels = 4;
const cropPaddingCssPixels = 2;
const maximumLegendTextCharacters = 4096;
const minimumLegendRepeatSpacingCssPixels = 0.25;
const maximumConcurrentLegendRenders = 2;

/** 只使用 Session 自有 Feature、Style 与 Canvas 绘制结构化图例小样。 */
export class PrintLegendGraphicRenderer {
  readonly #shapes: ShapeRegistry;
  readonly #styles: StyleCompiler;
  readonly #controllers = new Set<AbortController>();
  readonly #resources = new Set<LoadedStructuredLegendGraphics>();
  #destroyed = false;

  constructor(shapes: ShapeRegistry, styles: StyleCompiler) {
    this.#shapes = shapes;
    this.#styles = styles;
  }

  async prepare(legend: Readonly<PrintLegendResult>, options: Readonly<PrintLegendGraphicLoadOptions>): Promise<PrintStructuredLegendGraphicResources> {
    if (this.#destroyed) throw new ObjectDisposedError('Print legend graphic renderer has been destroyed');
    if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) throw new PrintError('resource-load-failed', 'Legend graphic timeout must be positive');
    if (options.signal.aborted) throw new PrintError('cancelled', 'Legend graphic rendering was cancelled');
    const resources = visibleStructuredLegendResources(legend);
    const controller = new AbortController();
    this.#controllers.add(controller);
    const cancel = (): void => controller.abort();
    options.signal.addEventListener('abort', cancel, { once: true });
    const pixelRatio = normalizePixelRatio(options.pixelRatio);
    const startedAt = Date.now();
    const entries: Array<readonly [string, HTMLCanvasElement] | undefined> = new Array(resources.length);
    let nextIndex = 0;
    const worker = async (): Promise<void> => {
      while (true) {
        if (controller.signal.aborted) throw new PrintError('cancelled', 'Legend graphic rendering was cancelled');
        const index = nextIndex;
        nextIndex += 1;
        const resource = resources[index];
        if (resource === undefined) return;
        const elapsed = Date.now() - startedAt;
        const remaining = Math.max(1, options.timeoutMs - elapsed);
        entries[index] = [
          structuredLegendKey(resource.symbol),
          await this.#render(resource.symbol, resource.descriptors, resource.icons, pixelRatio, controller.signal, remaining)
        ];
      }
    };
    const workers = Array.from({ length: Math.min(maximumConcurrentLegendRenders, resources.length) }, () => worker());
    try {
      await Promise.all(workers);
      if (this.#destroyed || options.signal.aborted) throw new PrintError('cancelled', 'Legend graphic rendering was cancelled');
      const completedEntries = entries.flatMap((entry) => (entry === undefined ? [] : [entry]));
      if (completedEntries.length !== resources.length)
        throw new PrintError('resource-load-failed', 'Legend graphic rendering ended before all symbols completed');
      const descriptors = Object.freeze(resources.flatMap((resource) => resource.descriptors));
      const loaded = new LoadedStructuredLegendGraphics(completedEntries, descriptors, () => this.#resources.delete(loaded));
      this.#resources.add(loaded);
      return loaded;
    } catch (error) {
      controller.abort();
      await Promise.allSettled(workers);
      for (const entry of entries) if (entry !== undefined) releaseCanvas(entry[1]);
      throw error;
    } finally {
      this.#controllers.delete(controller);
      options.signal.removeEventListener('abort', cancel);
    }
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    for (const controller of this.#controllers) controller.abort();
    this.#controllers.clear();
    for (const resources of [...this.#resources]) resources.destroy();
    this.#resources.clear();
  }

  async #render(
    symbol: Readonly<PrintStructuredLegendSymbol>,
    descriptors: readonly Readonly<PrintResourceDescriptor>[],
    iconSpecs: readonly Readonly<IsolatedIconSpec>[],
    pixelRatio: number,
    signal: AbortSignal,
    timeoutMs: number
  ): Promise<HTMLCanvasElement> {
    if (typeof document === 'undefined') throw new PrintError('resource-load-failed', 'Structured legend rendering requires a browser canvas');
    if (signal.aborted) throw new PrintError('cancelled', 'Legend graphic rendering was cancelled');
    assertLegendRepeatSpacingBudget(symbol);
    const definition = this.#shapes.get(symbol.shapeType);
    const profile = definition.legend;
    if (profile === undefined) throw new PrintError('resource-load-failed', `Shape legend profile is unavailable: ${symbol.shapeType}`);
    const state = definition.normalize(profile.createSampleState() as never);
    const sourceGeometry = definition.toRenderGeometry(state as never);
    definition.presentation?.validateStyle?.(symbol.style);
    const presentationGeometry =
      definition.presentation === undefined
        ? sourceGeometry
        : definition.presentation.present(
            state as never,
            symbol.style,
            createFramePresentationContext({ center: renderGeometryCenter(sourceGeometry), resolution: 1, rotation: 0 })
          ).geometry;
    const startedAt = Date.now();
    const sourceIconImages = await loadIsolatedIconCanvases(iconSpecs, descriptors, signal, timeoutMs);
    const tintedIconImages = new Map<string, HTMLCanvasElement>();
    try {
      for (const [index, stagingSize] of stagingSizes.entries()) {
        if (signal.aborted) throw new PrintError('cancelled', 'Legend graphic rendering was cancelled');
        const rendered = fitRenderGeometry(presentationGeometry, stagingSize, sampleSize);
        const feature = new Feature<Geometry>();
        projectRenderGeometry(feature, rendered);
        const styles = this.#styles.compileAt(symbol.style, feature, {
          resolution: 1,
          viewRotation: 0,
          viewport: { extent: [0, 0, stagingSize[0], stagingSize[1]], renderBufferPx: 0 },
          resolveIconImage: (icon) => {
            const source = sourceIconImages.get(isolatedIconKey(icon));
            if (source === undefined) throw new PrintError('resource-load-failed', 'Legend icon did not receive an isolated image canvas');
            return isolatedTintedIconCanvas(icon, source, tintedIconImages);
          }
        });
        if (!compiledStylesFitStaging(styles, stagingSize)) {
          if (index < stagingSizes.length - 1) continue;
          throw legendOverflowError(symbol, stagingSize);
        }
        await waitForStyleImages(styles, descriptors, signal, remainingTimeout(timeoutMs, startedAt));
        const staging = drawStructuredLegendFeature(feature, styles, stagingSize, pixelRatio, signal);
        try {
          const bounds = alphaBounds(staging);
          if (bounds === undefined || touchesCanvasEdge(bounds, staging, pixelRatio)) {
            if (index < stagingSizes.length - 1) continue;
            throw legendOverflowError(symbol, stagingSize);
          }
          return fitAlphaBounds(staging, pixelRatio, bounds);
        } catch (error) {
          if (isCanvasSecurityError(error)) throw createCorsTaintedCanvasError(error, descriptors);
          throw error;
        } finally {
          releaseCanvas(staging);
        }
      }
      throw new InvalidArgumentError(`legend-overflow: structured ${symbol.shapeType} symbol exceeds the rendering budget`);
    } finally {
      for (const canvas of tintedIconImages.values()) releaseCanvas(canvas);
      for (const canvas of sourceIconImages.values()) releaseCanvas(canvas);
    }
  }
}

function assertLegendRepeatSpacingBudget(symbol: Readonly<PrintStructuredLegendSymbol>): void {
  const candidates: Array<readonly [label: string, spacing: number]> = [];
  for (const decoration of symbol.style.decorations ?? []) {
    if (decoration.placement === 'repeat' && decoration.spacing !== undefined) {
      candidates.push(['arrow decoration', decoration.spacing]);
    }
  }
  for (const decoration of symbol.style.linework?.decorations ?? []) {
    if (decoration.placement.kind === 'repeat') candidates.push(['linework decoration', decoration.placement.spacing]);
  }
  const inlinePlacement = symbol.style.linework?.inlineText?.placement;
  if (inlinePlacement?.kind === 'repeat') candidates.push(['linework inline text', inlinePlacement.spacing]);
  const text = symbol.style.text;
  if (text?.placement === 'line' && text.repeat !== undefined) candidates.push(['line text', text.repeat]);
  const unsafe = candidates.find(([, spacing]) => spacing < minimumLegendRepeatSpacingCssPixels);
  if (unsafe !== undefined) {
    throw new InvalidArgumentError(`legend-overflow: ${unsafe[0]} repeat spacing must be at least ${minimumLegendRepeatSpacingCssPixels} CSS pixels`);
  }
}

class LoadedStructuredLegendGraphics implements PrintStructuredLegendGraphicResources {
  readonly #graphics: Map<string, HTMLCanvasElement>;
  readonly #onDestroy: () => void;
  readonly resourceDescriptors: readonly Readonly<PrintResourceDescriptor>[];
  #destroyed = false;

  constructor(
    entries: readonly (readonly [string, HTMLCanvasElement])[],
    resourceDescriptors: readonly Readonly<PrintResourceDescriptor>[],
    onDestroy: () => void
  ) {
    this.#graphics = new Map(entries);
    this.resourceDescriptors = resourceDescriptors;
    this.#onDestroy = onDestroy;
  }

  readonly resolve: PrintStructuredLegendGraphicResolver = (symbol) =>
    this.#destroyed || symbol.kind !== 'structured' ? undefined : this.#graphics.get(structuredLegendKey(symbol));

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    for (const canvas of this.#graphics.values()) releaseCanvas(canvas);
    this.#graphics.clear();
    this.#onDestroy();
  }
}

function visibleStructuredLegendResources(legend: Readonly<PrintLegendResult>): readonly Readonly<StructuredLegendResource>[] {
  const groups = new Set(legend.groups.filter((group) => group.visible !== false).map((group) => group.id));
  const resources = new Map<
    string,
    {
      symbol: Readonly<PrintStructuredLegendSymbol>;
      descriptors: Map<string, Readonly<PrintResourceDescriptor>>;
      icons: Map<string, Readonly<IsolatedIconSpec>>;
    }
  >();
  for (const item of legend.items) {
    if (item.visible === false || !groups.has(item.groupId) || item.symbol.kind !== 'structured') continue;
    const key = structuredLegendKey(item.symbol);
    let resource = resources.get(key);
    if (resource === undefined) {
      resource = { symbol: item.symbol, descriptors: new Map(), icons: new Map() };
      resources.set(key, resource);
    }
    for (const icon of isolatedIconSpecs(item.symbol.style)) {
      const descriptor = Object.freeze<PrintResourceDescriptor>({
        layerId: legendLayerId(item),
        resourceType: 'icon',
        sourceId: sanitizePrintSourceId(icon.src)
      });
      resource.descriptors.set(`${descriptor.layerId}\u0000${descriptor.sourceId}`, descriptor);
      resource.icons.set(isolatedIconKey(icon), icon);
    }
  }
  return Object.freeze(
    [...resources.values()].map(({ symbol, descriptors, icons }) =>
      Object.freeze({ symbol, descriptors: Object.freeze([...descriptors.values()]), icons: Object.freeze([...icons.values()]) })
    )
  );
}

function structuredLegendKey(symbol: Readonly<PrintStructuredLegendSymbol>): string {
  return JSON.stringify([symbol.shapeType, symbol.style]);
}

function isolatedIconSpecs(value: unknown): readonly Readonly<IsolatedIconSpec>[] {
  const icons = new Map<string, Readonly<IsolatedIconSpec>>();
  const visit = (candidate: unknown): void => {
    if (candidate === null || typeof candidate !== 'object') return;
    if (Array.isArray(candidate)) {
      for (const item of candidate) visit(item);
      return;
    }
    const record = candidate as Record<string, unknown>;
    if (record.type === 'icon' && typeof record.src === 'string') {
      const crossOrigin = typeof record.crossOrigin === 'string' || record.crossOrigin === null ? record.crossOrigin : undefined;
      const icon = Object.freeze<IsolatedIconSpec>({ src: record.src, ...(crossOrigin === undefined ? {} : { crossOrigin }) });
      icons.set(isolatedIconKey(icon), icon);
    }
    for (const child of Object.values(record)) visit(child);
  };
  visit(value);
  return Object.freeze([...icons.values()]);
}

function isolatedIconKey(spec: Readonly<Pick<IconSymbolSpec, 'src' | 'crossOrigin'>>): string {
  return JSON.stringify([spec.crossOrigin ?? null, spec.src]);
}

function isolatedTintedIconCanvas(spec: Readonly<IconSymbolSpec>, source: HTMLCanvasElement, tinted: Map<string, HTMLCanvasElement>): HTMLCanvasElement {
  if (spec.color === undefined) return source;
  const key = JSON.stringify([isolatedIconKey(spec), spec.color]);
  const cached = tinted.get(key);
  if (cached !== undefined) return cached;
  const canvas = createCanvas(source.width, source.height, 1);
  const context = canvas.getContext('2d');
  if (context === null) {
    releaseCanvas(canvas);
    throw new PrintError('resource-load-failed', 'Unable to create an isolated tinted legend icon canvas');
  }
  try {
    context.drawImage(source, 0, 0);
    context.globalCompositeOperation = 'multiply';
    context.fillStyle = colorToCss(spec.color);
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(source, 0, 0);
    context.globalCompositeOperation = 'source-over';
  } catch (error) {
    releaseCanvas(canvas);
    throw new PrintError('resource-load-failed', 'Legend icon tinting failed inside the isolated canvas', { cause: error });
  }
  tinted.set(key, canvas);
  return canvas;
}

function colorToCss(color: Color): string {
  if (typeof color === 'string') return color;
  return color.length === 4 ? `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${color[3]})` : `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
}

function legendLayerId(item: Readonly<PrintLegendItem>): string {
  const encodedFromSource = item.sourceKey?.split('|', 1)[0];
  const encodedFromGroup = item.groupId.startsWith('layer:') ? item.groupId.slice(6).split('|', 1)[0] : undefined;
  const encoded = encodedFromSource ?? encodedFromGroup;
  if (encoded === undefined || encoded.length === 0) return item.groupId.trim() || 'legend';
  try {
    return decodeURIComponent(encoded).trim() || 'legend';
  } catch {
    return encoded;
  }
}

async function loadIsolatedIconCanvases(
  specs: readonly Readonly<IsolatedIconSpec>[],
  descriptors: readonly Readonly<PrintResourceDescriptor>[],
  signal: AbortSignal,
  timeoutMs: number
): Promise<ReadonlyMap<string, HTMLCanvasElement>> {
  const startedAt = Date.now();
  const loads = specs.map(async (spec) => {
    const canvas = await loadIsolatedIconCanvas(spec, descriptors, signal, remainingTimeout(timeoutMs, startedAt));
    return [isolatedIconKey(spec), canvas] as const;
  });
  try {
    return new Map(await Promise.all(loads));
  } catch (error) {
    const settled = await Promise.allSettled(loads);
    for (const result of settled) if (result.status === 'fulfilled') releaseCanvas(result.value[1]);
    throw error;
  }
}

function loadIsolatedIconCanvas(
  spec: Readonly<IsolatedIconSpec>,
  descriptors: readonly Readonly<PrintResourceDescriptor>[],
  signal: AbortSignal,
  timeoutMs: number
): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    if (typeof globalThis.Image !== 'function') {
      reject(new PrintError('resource-load-failed', 'Legend icon loading is unavailable', { details: { candidates: descriptors } }));
      return;
    }
    if (signal.aborted) {
      reject(new PrintError('cancelled', 'Legend icon loading was cancelled'));
      return;
    }
    const image = new globalThis.Image();
    let settled = false;
    const cleanup = (): void => {
      globalThis.clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      image.onload = null;
      image.onerror = null;
      if (typeof image.removeAttribute === 'function') image.removeAttribute('src');
      else image.src = '';
    };
    const fail = (error: PrintError | InvalidArgumentError): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const abort = (): void => fail(new PrintError('cancelled', 'Legend icon loading was cancelled'));
    const timer = globalThis.setTimeout(
      () =>
        fail(
          new PrintError('resource-timeout', 'Legend icon loading timed out', {
            details: { candidates: descriptors, timeoutMs }
          })
        ),
      timeoutMs
    );
    signal.addEventListener('abort', abort, { once: true });
    image.onload = () => {
      if (settled) return;
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
        fail(new PrintError('resource-load-failed', 'Legend icon has no finite intrinsic size', { details: { candidates: descriptors } }));
        return;
      }
      if (width * height > maximumIconPixels) {
        fail(new InvalidArgumentError(`legend-overflow: icon source exceeds the ${maximumIconPixels} pixel decoding budget`));
        return;
      }
      const canvas = createCanvas(width, height, 1);
      const context = canvas.getContext('2d');
      if (context === null) {
        releaseCanvas(canvas);
        fail(new PrintError('resource-load-failed', 'Unable to create an isolated legend icon canvas'));
        return;
      }
      try {
        context.drawImage(image, 0, 0, width, height);
      } catch (error) {
        releaseCanvas(canvas);
        fail(
          new PrintError('resource-load-failed', 'Legend icon could not be copied into an isolated canvas', {
            cause: error,
            details: { candidates: descriptors }
          })
        );
        return;
      }
      settled = true;
      cleanup();
      resolve(canvas);
    };
    image.onerror = () => fail(imageLoadError(descriptors));
    if (spec.crossOrigin !== undefined && spec.crossOrigin !== null) image.crossOrigin = spec.crossOrigin;
    image.src = spec.src;
  });
}

function remainingTimeout(timeoutMs: number, startedAt: number): number {
  return Math.max(1, timeoutMs - (Date.now() - startedAt));
}

async function waitForStyleImages(
  styles: readonly Style[],
  descriptors: readonly Readonly<PrintResourceDescriptor>[],
  signal: AbortSignal,
  timeoutMs: number
): Promise<void> {
  const images = new Set<ImageStyle>();
  for (const style of styles) {
    const image = style.getImage();
    if (image !== null) images.add(image);
  }
  await Promise.all([...images].map((image) => waitForImage(image, descriptors, signal, timeoutMs)));
}

function waitForImage(image: ImageStyle, descriptors: readonly Readonly<PrintResourceDescriptor>[], signal: AbortSignal, timeoutMs: number): Promise<void> {
  const state = image.getImageState();
  if (state === ImageState.LOADED || state === ImageState.EMPTY) return Promise.resolve();
  if (state === ImageState.ERROR) return Promise.reject(imageLoadError(descriptors));
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: PrintError): void => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      image.unlistenImageChange(changed);
      if (error === undefined) resolve();
      else reject(error);
    };
    const changed = (): void => {
      const next = image.getImageState();
      if (next === ImageState.LOADED || next === ImageState.EMPTY) finish();
      else if (next === ImageState.ERROR) finish(imageLoadError(descriptors));
    };
    const abort = (): void => finish(new PrintError('cancelled', 'Legend graphic image loading was cancelled'));
    const timer = globalThis.setTimeout(
      () => finish(new PrintError('resource-timeout', 'Legend graphic image loading timed out', { details: { candidates: descriptors, timeoutMs } })),
      timeoutMs
    );
    signal.addEventListener('abort', abort, { once: true });
    image.listenImageChange(changed);
    image.load();
    changed();
  });
}

function imageLoadError(descriptors: readonly Readonly<PrintResourceDescriptor>[]): PrintError {
  return new PrintError('resource-load-failed', 'Legend graphic image failed to load', { details: { candidates: descriptors } });
}

function compiledStylesFitStaging(styles: readonly Style[], stagingSize: readonly [number, number]): boolean {
  return styleGeometriesFitStaging(styles, stagingSize) && iconStylesFitStaging(styles, stagingSize) && textStylesFitStaging(styles, stagingSize);
}

function styleGeometriesFitStaging(styles: readonly Style[], stagingSize: readonly [number, number]): boolean {
  for (const style of styles) {
    const geometry = style.getGeometry();
    if (geometry === null || typeof geometry === 'string' || typeof geometry === 'function' || !('getExtent' in geometry)) continue;
    const extent = geometry.getExtent();
    if (extent.length < 4 || extent.some((value) => !Number.isFinite(value))) return false;
    if (
      extent[0] < edgeGuardCssPixels ||
      extent[1] < edgeGuardCssPixels ||
      extent[2] > stagingSize[0] - edgeGuardCssPixels ||
      extent[3] > stagingSize[1] - edgeGuardCssPixels
    ) {
      return false;
    }
  }
  return true;
}

function iconStylesFitStaging(styles: readonly Style[], stagingSize: readonly [number, number]): boolean {
  const availableX = stagingSize[0] / 2 - edgeGuardCssPixels - sampleSize[0] / 2;
  const availableY = stagingSize[1] / 2 - edgeGuardCssPixels - sampleSize[1] / 2;
  for (const style of styles) {
    const image = style.getImage();
    if (!(image instanceof Icon) && !(image instanceof IsolatedCanvasIcon)) continue;
    const size = image.getSize();
    const anchor = image.getAnchor();
    if (size === null || anchor === null) return false;
    const scale = image.getScaleArray();
    const rotation = image.getRotation();
    if (![...size, ...anchor, ...scale, rotation].every(Number.isFinite)) return false;
    const corners = [
      [-anchor[0] * scale[0], -anchor[1] * scale[1]],
      [(size[0] - anchor[0]) * scale[0], -anchor[1] * scale[1]],
      [(size[0] - anchor[0]) * scale[0], (size[1] - anchor[1]) * scale[1]],
      [-anchor[0] * scale[0], (size[1] - anchor[1]) * scale[1]]
    ] as const;
    const cosine = Math.cos(rotation);
    const sine = Math.sin(rotation);
    let extentX = 0;
    let extentY = 0;
    for (const corner of corners) {
      extentX = Math.max(extentX, Math.abs(corner[0] * cosine - corner[1] * sine));
      extentY = Math.max(extentY, Math.abs(corner[0] * sine + corner[1] * cosine));
    }
    if (extentX > availableX || extentY > availableY) return false;
  }
  return true;
}

function textStylesFitStaging(styles: readonly Style[], stagingSize: readonly [number, number]): boolean {
  const texts = styles.map((style) => style.getText()).filter((text): text is Text => text !== null);
  if (texts.length === 0) return true;
  const context = document.createElement('canvas').getContext('2d');
  if (context === null) return false;
  const availableX = stagingSize[0] / 2 - edgeGuardCssPixels - sampleSize[0] / 2;
  const availableY = stagingSize[1] / 2 - edgeGuardCssPixels - sampleSize[1] / 2;
  return texts.every((text) => {
    const extent = textVisualExtent(text, context);
    return extent !== undefined && extent[0] <= availableX && extent[1] <= availableY;
  });
}

function textVisualExtent(textStyle: Text, context: CanvasRenderingContext2D): readonly [number, number] | undefined {
  const text = textStyle.getText();
  if (text === undefined) return [0, 0];
  const value = Array.isArray(text) ? text.filter((item): item is string => typeof item === 'string').join('') : text;
  if (value.length > maximumLegendTextCharacters) return undefined;
  const lines = value.split('\n');
  const font = textStyle.getFont() ?? '10px sans-serif';
  context.font = font;
  let width = 0;
  let lineHeight = fontPixelSize(font) * 1.2;
  try {
    for (const line of lines) {
      const metrics = context.measureText(line);
      if (!Number.isFinite(metrics.width)) return undefined;
      width = Math.max(width, metrics.width);
      const measuredHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
      if (Number.isFinite(measuredHeight) && measuredHeight > 0) lineHeight = Math.max(lineHeight, measuredHeight);
    }
  } catch {
    width = Math.max(...lines.map((line) => Array.from(line).length * fontPixelSize(font) * 0.6), 0);
  }
  const padding = textStyle.getPadding() ?? [0, 0, 0, 0];
  const strokeWidth = Math.max(textStyle.getStroke()?.getWidth() ?? 0, textStyle.getBackgroundStroke()?.getWidth() ?? 0);
  const horizontalStroke = strokeWidth / 2;
  const verticalStroke = strokeWidth / 2;
  const align = textStyle.getTextAlign() ?? 'center';
  const baseline = textStyle.getTextBaseline() ?? 'middle';
  const textHeight = lineHeight * Math.max(1, lines.length);
  const left = (align === 'left' || align === 'start' ? 0 : align === 'right' || align === 'end' ? width : width / 2) + padding[3] + horizontalStroke;
  const right = (align === 'left' || align === 'start' ? width : align === 'right' || align === 'end' ? 0 : width / 2) + padding[1] + horizontalStroke;
  const bottomAligned = baseline === 'bottom' || baseline === 'alphabetic' || baseline === 'ideographic';
  const top = (baseline === 'top' || baseline === 'hanging' ? 0 : bottomAligned ? textHeight : textHeight / 2) + padding[0] + verticalStroke;
  const bottom = (baseline === 'top' || baseline === 'hanging' ? textHeight : bottomAligned ? 0 : textHeight / 2) + padding[2] + verticalStroke;
  const scale = textStyle.getScaleArray();
  const corners = [
    [-left * scale[0], -top * scale[1]],
    [right * scale[0], -top * scale[1]],
    [right * scale[0], bottom * scale[1]],
    [-left * scale[0], bottom * scale[1]]
  ] as const;
  const rotation = textStyle.getRotation() ?? 0;
  if (![width, lineHeight, ...padding, ...scale, rotation, textStyle.getOffsetX(), textStyle.getOffsetY()].every(Number.isFinite)) return undefined;
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  let extentX = 0;
  let extentY = 0;
  for (const corner of corners) {
    const x = corner[0] * cosine - corner[1] * sine + textStyle.getOffsetX();
    const y = corner[0] * sine + corner[1] * cosine + textStyle.getOffsetY();
    extentX = Math.max(extentX, Math.abs(x));
    extentY = Math.max(extentY, Math.abs(y));
  }
  return Number.isFinite(extentX) && Number.isFinite(extentY) ? [extentX, extentY] : undefined;
}

function fontPixelSize(font: string): number {
  const match = /(?:^|\s)(\d+(?:\.\d+)?)px(?:\s|\/|$)/iu.exec(font);
  if (match === null) return 10;
  const size = Number.parseFloat(match[1]);
  return Number.isFinite(size) && size > 0 ? size : 10;
}

function legendOverflowError(symbol: Readonly<PrintStructuredLegendSymbol>, stagingSize: readonly [number, number]): InvalidArgumentError {
  return new InvalidArgumentError(`legend-overflow: structured ${symbol.shapeType} symbol exceeds the ${stagingSize[0]} × ${stagingSize[1]} CSS pixel budget`);
}

function drawStructuredLegendFeature(
  feature: Feature<Geometry>,
  styles: readonly Style[],
  stagingSize: readonly [number, number],
  pixelRatio: number,
  signal: AbortSignal
): HTMLCanvasElement {
  const staging = createStagingCanvas(stagingSize[0], stagingSize[1], pixelRatio);
  try {
    const context = staging.getContext('2d');
    if (context === null) throw new PrintError('resource-load-failed', 'Unable to create a structured legend canvas');
    const renderer = toContext(context, { size: [stagingSize[0], stagingSize[1]], pixelRatio });
    const ordered = styles
      .map((style, index) => ({ style, index }))
      .sort((left, right) => {
        const difference = (left.style.getZIndex() ?? 0) - (right.style.getZIndex() ?? 0);
        return difference === 0 ? left.index - right.index : difference;
      });
    for (const { style } of ordered) renderer.drawFeature(feature, style);
    if (signal.aborted) throw new PrintError('cancelled', 'Legend graphic rendering was cancelled');
    return staging;
  } catch (error) {
    releaseCanvas(staging);
    throw error;
  }
}

function renderGeometryCenter(rendered: PresentationGeometryState): Coordinate {
  if (rendered.type === 'point') return [...rendered.coordinates] as Coordinate;
  const extent = renderExtent(rendered);
  return [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2];
}

function fitRenderGeometry(
  rendered: PresentationGeometryState,
  staging: readonly [number, number],
  sample: readonly [number, number]
): PresentationGeometryState {
  const center: Coordinate = [staging[0] / 2, staging[1] / 2];
  if (rendered.type === 'point') return { type: 'point', coordinates: center };
  const extent = renderExtent(rendered);
  const width = extent[2] - extent[0];
  const height = extent[3] - extent[1];
  const scaleX = width > 0 ? sample[0] / width : Number.POSITIVE_INFINITY;
  const scaleY = height > 0 ? sample[1] / height : Number.POSITIVE_INFINITY;
  const scale = Number.isFinite(Math.min(scaleX, scaleY)) ? Math.min(scaleX, scaleY) : 1;
  const sourceCenter: Coordinate = [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2];
  const coordinate = (value: Coordinate): Coordinate => [center[0] + (value[0] - sourceCenter[0]) * scale, center[1] - (value[1] - sourceCenter[1]) * scale];
  if (rendered.type === 'geometry-collection') {
    return {
      type: 'geometry-collection',
      children: rendered.children.map((child) => transformRenderGeometry(child, coordinate, scale)),
      ...(rendered.label === undefined
        ? {}
        : {
            label: {
              ...rendered.label,
              coordinate: coordinate(rendered.label.coordinate),
              visualScale: (rendered.label.visualScale ?? 1) * scale
            }
          })
    };
  }
  return transformRenderGeometry(rendered, coordinate, scale);
}

function transformRenderGeometry(rendered: RenderGeometryState, coordinate: (value: Coordinate) => Coordinate, scale: number): RenderGeometryState {
  if (rendered.type === 'point') return { type: 'point', coordinates: coordinate(rendered.coordinates) };
  if (rendered.type === 'polyline') return { type: 'polyline', coordinates: rendered.coordinates.map(coordinate) };
  if (rendered.type === 'polygon') {
    return {
      type: 'polygon',
      coordinates: rendered.coordinates.map((ring) => ring.map(coordinate)),
      ...(rendered.label === undefined
        ? {}
        : {
            label: {
              ...rendered.label,
              coordinate: coordinate(rendered.label.coordinate),
              visualScale: (rendered.label.visualScale ?? 1) * scale
            }
          })
    };
  }
  return { type: 'circle', center: coordinate(rendered.center), radius: rendered.radius * scale };
}

function renderExtent(rendered: PresentationGeometryState): readonly [number, number, number, number] {
  if (rendered.type === 'point') {
    return [rendered.coordinates[0], rendered.coordinates[1], rendered.coordinates[0], rendered.coordinates[1]];
  }
  if (rendered.type === 'circle') {
    return [
      rendered.center[0] - rendered.radius,
      rendered.center[1] - rendered.radius,
      rendered.center[0] + rendered.radius,
      rendered.center[1] + rendered.radius
    ];
  }
  if (rendered.type === 'geometry-collection') {
    const extents = rendered.children.map(renderExtent);
    return [
      Math.min(...extents.map((extent) => extent[0])),
      Math.min(...extents.map((extent) => extent[1])),
      Math.max(...extents.map((extent) => extent[2])),
      Math.max(...extents.map((extent) => extent[3]))
    ];
  }
  const coordinates = rendered.type === 'polyline' ? rendered.coordinates : rendered.coordinates.flat();
  let minimumX = Number.POSITIVE_INFINITY;
  let minimumY = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY;
  let maximumY = Number.NEGATIVE_INFINITY;
  for (const coordinate of coordinates) {
    minimumX = Math.min(minimumX, coordinate[0]);
    minimumY = Math.min(minimumY, coordinate[1]);
    maximumX = Math.max(maximumX, coordinate[0]);
    maximumY = Math.max(maximumY, coordinate[1]);
  }
  return [minimumX, minimumY, maximumX, maximumY];
}

function alphaBounds(staging: HTMLCanvasElement): AlphaBounds | undefined {
  const context = staging.getContext('2d');
  if (context === null) throw new PrintError('resource-load-failed', 'Unable to inspect the structured legend canvas');
  const pixels = context.getImageData(0, 0, staging.width, staging.height).data;
  let left = staging.width;
  let top = staging.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < staging.height; y += 1) {
    for (let x = 0; x < staging.width; x += 1) {
      if (pixels[(y * staging.width + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  return right < left || bottom < top ? undefined : { left, top, right, bottom };
}

function touchesCanvasEdge(bounds: Readonly<AlphaBounds>, canvas: HTMLCanvasElement, pixelRatio: number): boolean {
  const margin = Math.max(1, Math.ceil(pixelRatio * edgeGuardCssPixels));
  return bounds.left <= margin || bounds.top <= margin || bounds.right >= canvas.width - 1 - margin || bounds.bottom >= canvas.height - 1 - margin;
}

function fitAlphaBounds(staging: HTMLCanvasElement, pixelRatio: number, bounds: Readonly<AlphaBounds>): HTMLCanvasElement {
  const padding = Math.max(1, Math.ceil(pixelRatio * cropPaddingCssPixels));
  const left = Math.max(0, bounds.left - padding);
  const top = Math.max(0, bounds.top - padding);
  const right = Math.min(staging.width - 1, bounds.right + padding);
  const bottom = Math.min(staging.height - 1, bounds.bottom + padding);
  const sourceWidth = right - left + 1;
  const sourceHeight = bottom - top + 1;
  const output = createCanvas(outputSize[0], outputSize[1], pixelRatio);
  const outputContext = output.getContext('2d');
  if (outputContext === null) {
    releaseCanvas(output);
    throw new PrintError('resource-load-failed', 'Unable to create the fitted legend canvas');
  }
  const maximumWidth = outputSize[0] * pixelRatio;
  const maximumHeight = outputSize[1] * pixelRatio;
  const scale = Math.min(1, maximumWidth / sourceWidth, maximumHeight / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  try {
    outputContext.drawImage(staging, left, top, sourceWidth, sourceHeight, (output.width - width) / 2, (output.height - height) / 2, width, height);
  } catch (error) {
    releaseCanvas(output);
    throw error;
  }
  return output;
}

function createStagingCanvas(width: number, height: number, pixelRatio: number): HTMLCanvasElement {
  const backingWidth = Math.max(1, Math.round(width * pixelRatio));
  const backingHeight = Math.max(1, Math.round(height * pixelRatio));
  if (backingWidth > maximumStagingDimension || backingHeight > maximumStagingDimension || backingWidth * backingHeight > maximumStagingPixels) {
    throw new InvalidArgumentError(
      `legend-overflow: staging canvas exceeds the ${maximumStagingDimension}px / ${maximumStagingPixels} pixel backing-store budget`
    );
  }
  return createCanvas(width, height, pixelRatio);
}

function createCanvas(width: number, height: number, pixelRatio: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * pixelRatio));
  canvas.height = Math.max(1, Math.round(height * pixelRatio));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  return canvas;
}

function normalizePixelRatio(value: number | undefined): number {
  if (value === undefined) return 1;
  return Number.isFinite(value) && value > 0 ? Math.min(8, value) : 1;
}

function isCanvasSecurityError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'SecurityError';
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 1;
  canvas.height = 1;
}
