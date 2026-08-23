import { cloneCoreState } from '../../core/common/clone.js';
import type { ElementStore } from '../../core/element/ElementStore.js';
import type { ElementSelector } from '../../core/element/types.js';
import { InvalidArgumentError, UnsupportedOperationError } from '../../core/errors.js';
import type { ShapeDefinition } from '../../core/shape/types.js';
import {
  assertCalloutStyleShapeCompatibility,
  assertFlagStyleShapeCompatibility,
  assertLineworkStyleShapeCompatibility
} from '../../core/style/compatibility.js';
import { isNativeStyleRef, type ElementStyleState, type LineworkSpec, type StylePatch, type StyleSpec } from '../../core/style/types.js';
import { assertStructuredStylePatchData, assertStructuredStyleSpec } from '../../core/style/validation.js';
import type { ElementChangeSet } from '../../core/transaction/types.js';

export { assertStructuredStyleSpec };

/** 通过 ElementStore 事务设置、合并和复制 Element 样式。 */
export class StyleService {
  /** Element 状态真源；所有持久样式更新都通过事务提交。 */
  readonly #store: ElementStore;

  /** 创建样式服务。 */
  constructor(store: ElementStore) {
    this.#store = store;
  }

  /** 为匹配元素替换完整样式。 */
  set(selector: ElementSelector, style: ElementStyleState): ElementChangeSet {
    return this.setResolved(selector, () => style);
  }

  /** 在事务内解析一次样式，再替换所有匹配 Element 的样式。 */
  setResolved(selector: ElementSelector, resolveStyle: () => ElementStyleState): ElementChangeSet {
    return this.#store.transaction((transaction) => {
      const safeStyle = cloneStyleState(resolveStyle());
      transaction.update(selector, { style: safeStyle });
    }).changes;
  }

  /** 将结构化样式补丁合并到匹配元素。 */
  patch(selector: ElementSelector, patch: StylePatch): ElementChangeSet {
    return this.#store.transaction((transaction) => {
      const safePatch = cloneCoreState(patch);
      assertStylePatch(safePatch);
      // 即使补丁为空，也在事务的只读阶段完成破坏性选择器校验和 getter 防护。
      transaction.update(selector, {});

      const matches = transaction.query(selector);
      if (matches.some((state) => isNativeStyleRef(state.style))) {
        throw new UnsupportedOperationError('Native styles cannot be patched as structured style data');
      }
      if (Reflect.ownKeys(safePatch).length === 0) return;
      const replacements = matches.map((state) => {
        if (isNativeStyleRef(state.style)) throw new UnsupportedOperationError('Native styles cannot be patched as structured style data');
        const merged = mergeStyle(state.style, safePatch);
        assertStructuredStyleSpec(merged);
        return { id: state.id, style: merged };
      });

      for (const replacement of replacements) transaction.update({ id: replacement.id }, { style: replacement.style });
    }).changes;
  }

  /** 断言样式是可编辑的结构化样式。 */
  assertStructured(style: ElementStyleState): asserts style is StyleSpec {
    if (isNativeStyleRef(style)) throw new UnsupportedOperationError('The operation requires a structured style');
    assertStructuredStyleSpec(style);
  }

  /** 返回样式的安全副本。 */
  clone(style: ElementStyleState): ElementStyleState {
    if (isNativeStyleRef(style)) return style;
    assertStructuredStyleSpec(style);
    return cloneMutable(cloneCoreState(style)) as StyleSpec;
  }

  /** 将结构化样式复制为可序列化数据。 */
  serialize(style: ElementStyleState): StyleSpec {
    if (isNativeStyleRef(style)) throw new UnsupportedOperationError('Native styles cannot be serialized');
    assertStructuredStyleSpec(style);
    return cloneMutable(cloneCoreState(style)) as StyleSpec;
  }
}

/** 复制并校验元素样式状态。 */
function cloneStyleState(style: ElementStyleState): ElementStyleState {
  if (isNativeStyleRef(style)) return style;
  const cloned = cloneCoreState(style);
  assertStructuredStyleSpec(cloned);
  return cloned;
}

/** 合并完整结构化样式与局部补丁。 */
function mergeStyle(style: StyleSpec, patch: StylePatch): StyleSpec {
  const merged = mergePlain(style, patch) as StyleSpec;
  if (hasDefined(patch as Record<string, unknown>, 'linework')) {
    merged.linework = cloneMutable(patch.linework) as LineworkSpec;
  }
  return merged;
}

/** 递归合并普通对象，并支持用 undefined 删除字段。 */
function mergePlain(base: unknown, patch: object): object {
  const patchRecord = patch as Record<string, unknown>;
  const baseRecord = isPlainObject(base) ? (base as Record<string, unknown>) : undefined;
  const replacesDiscriminator =
    hasOwn(patchRecord, 'type') && patchRecord.type !== undefined && (baseRecord === undefined || patchRecord.type !== baseRecord.type);
  const result = replacesDiscriminator || baseRecord === undefined ? {} : (cloneMutable(baseRecord) as Record<string, unknown>);

  for (const key of Reflect.ownKeys(patchRecord)) {
    if (typeof key !== 'string') throw new InvalidArgumentError('Style patches cannot contain symbol properties');
    const value = patchRecord[key];
    if (value === undefined) {
      delete result[key];
    } else if (isPlainObject(value)) {
      result[key] = mergePlain(result[key], value);
    } else {
      result[key] = cloneMutable(value);
    }
  }
  return result;
}

/** 深度复制为可修改值。 */
function cloneMutable(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cloneMutable);
  if (!isPlainObject(value)) return cloneCoreState(value);
  const clone = Object.create(Object.getPrototypeOf(value)) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') throw new InvalidArgumentError('Structured styles cannot contain symbol properties');
    clone[key] = cloneMutable((value as Record<string, unknown>)[key]);
  }
  return clone;
}

/** StylePatch 的公共边界仍由 StyleService 私有持有。 */
function assertStylePatch(value: unknown): asserts value is StylePatch {
  assertStructuredStylePatchData(value);
}

/** 确认路径线饰与 ShapeDefinition 声明的最终路径轮廓语义一致。 */
export function assertLineworkShapeCompatibility(style: ElementStyleState, definition: ShapeDefinition): void {
  assertLineworkStyleShapeCompatibility(style, definition.type, definition.pathContour);
}

/** Callout 专属样式不能静默附着到其他 Shape。 */
export function assertCalloutShapeCompatibility(style: ElementStyleState, definition: ShapeDefinition): void {
  assertCalloutStyleShapeCompatibility(style, definition.type);
}

/** 旗帜专属样式不能静默附着到其他 Shape。 */
export function assertFlagShapeCompatibility(style: ElementStyleState, definition: ShapeDefinition): void {
  assertFlagStyleShapeCompatibility(style, definition.type);
}

function isPlainObject(value: unknown): value is object {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function hasDefined(value: Record<string, unknown>, key: string): boolean {
  return hasOwn(value, key) && value[key] !== undefined;
}
