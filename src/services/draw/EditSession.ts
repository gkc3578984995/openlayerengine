import { cloneCoreState } from '../../core/common/clone.js';
import { runFinalizers } from '../../core/common/dispose.js';
import type { Coordinate } from '../../core/common/types.js';
import { canonicalizeWorldEdit, placeCoordinateInEditWorld } from '../../core/common/worldWrap.js';
import type { ElementStore } from '../../core/element/ElementStore.js';
import type { ElementState } from '../../core/element/types.js';
import { InvalidArgumentError, ObjectDisposedError } from '../../core/errors.js';
import type { InputEventMap } from '../../core/ports/InputPort.js';
import { unprotectedElementGuard, type ElementProtectionChange, type ElementProtectionGuard } from '../../core/ports/ElementProtectionPort.js';
import type { CursorPort, CursorViewHandle } from '../../core/ports/CursorPort.js';
import type {
  EditControlAnchor,
  EditInteractionAnchor,
  EditInteractionEvent,
  EditInteractionHandle,
  EditInteractionPort,
  EditInteractionRenderState
} from '../../core/ports/EditInteractionPort.js';
import { defaultErrorReporter, type ErrorReporter } from '../../core/ports/ErrorReporter.js';
import type { ShapeProjectionPort } from '../../core/ports/ShapeProjectionPort.js';
import type { ShapePresentationPort } from '../../core/ports/ShapePresentationPort.js';
import type { TooltipPort, TooltipViewHandle } from '../../core/ports/TooltipPort.js';
import type {
  ControlPointHandle,
  ControlPointTopology,
  PresentationGeometryState,
  ShapeDefinition,
  ShapeEditTopology,
  ShapeState
} from '../../core/shape/types.js';
import { trustedShapeControlPointAt } from '../../core/shape/trustedRender.js';
import type { ElementChangeSet, ElementGeneration, ElementRevision } from '../../core/transaction/types.js';
import type { InteractionCoordinator } from '../events/InteractionCoordinator.js';
import { formatTooltipLines } from '../events/TooltipFormatting.js';
import type { ContextMenuDecision, ExclusiveInteractionSession, InteractionCancelReason, InteractionStatus } from '../events/types.js';
import type { EditCancelReason, InternalEditOptions, InternalEditSession, InternalEditSessionEventMap, SessionKeyboardInput } from './types.js';

/**
 * 内部编辑状态机的装配依赖。
 *
 * @internal
 */
export interface EditSessionDependencies {
  /** Element 状态真源；Session 完成时才提交工作态。 */
  readonly store: ElementStore;
  /** 当前 Shape 的拓扑与几何规则真源。 */
  readonly definition: ShapeDefinition;
  /** 协调指针交互互斥，并在替换前清理旧 Session。 */
  readonly coordinator: InteractionCoordinator;
  /** 隔离编辑 Adapter 的交互 Port。 */
  readonly port: EditInteractionPort;
  /** 在 Element 规范状态与 View 工作态之间换算图形。 */
  readonly shapeProjection: ShapeProjectionPort;
  /** 在当前 View 中完成 Shape 布局、渲染和上下文编辑。 */
  readonly shapePresentation: ShapePresentationPort;
  /** Element 协同保护门禁。 */
  readonly protection?: ElementProtectionGuard;
  /** 目标元素 ID。 */
  readonly elementId: string;
  /** 目标元素预期代次。 */
  readonly expectedGeneration?: ElementGeneration;
  /** 编辑会话配置。 */
  readonly options: Readonly<InternalEditOptions>;
  /** 可选的键盘输入。 */
  readonly input?: SessionKeyboardInput;
  /** 可选的跟随鼠标交互提示端口。 */
  readonly tooltipPort?: TooltipPort;
  /** 可选的地图交互光标端口。 */
  readonly cursorPort?: CursorPort;
  /** 可选的错误报告器。 */
  readonly errorReporter?: ErrorReporter;
  /** 会话进入终态后的回调。 */
  readonly onTerminal: () => void;
}

/**
 * 维护规范工作态、预览和历史的语义 Edit Session；OpenLayers 只存在于 Adapter 边界。
 *
 * @typeParam T 元素附加业务数据的类型。
 * @internal
 */
export class EditSession<T = unknown> implements InternalEditSession<T>, ExclusiveInteractionSession {
  /** Element 状态真源；Session 完成时才提交工作态。 */
  readonly #store: ElementStore;
  /** 当前 Shape 的拓扑与几何规则真源。 */
  readonly #definition: ShapeDefinition;
  /** 协调指针交互互斥，并在替换前清理旧 Session。 */
  readonly #coordinator: InteractionCoordinator;
  /** 隔离编辑 Adapter 的交互 Port。 */
  readonly #port: EditInteractionPort;
  /** 在 Element 规范状态与 View 工作态之间换算图形。 */
  readonly #shapeProjection: ShapeProjectionPort;
  /** 在当前 View 中完成 Shape 布局、渲染和上下文编辑。 */
  readonly #shapePresentation: ShapePresentationPort;
  /** Element 协同保护门禁。 */
  readonly #protection: ElementProtectionGuard;
  /** 目标元素预期代次。 */
  readonly #expectedGeneration: ElementGeneration;
  /** 编辑会话配置。 */
  readonly #options: Readonly<InternalEditOptions>;
  /** 可选的键盘输入。 */
  readonly #input: SessionKeyboardInput | undefined;
  /** 可选的跟随鼠标交互提示端口。 */
  readonly #tooltipPort: TooltipPort | undefined;
  /** 可选的地图交互光标端口。 */
  readonly #cursorPort: CursorPort | undefined;
  /** 会话错误报告器。 */
  readonly #errorReporter: ErrorReporter;
  /** 会话终止回调。 */
  readonly #onTerminal: () => void;
  /** 按事件类型保存的监听器。 */
  readonly #listeners = new Map<keyof InternalEditSessionEventMap<T>, Map<number, (event: never) => void>>();
  /** `finished` Promise 的兑现函数。 */
  #resolveFinished!: (state: Readonly<ElementState<T>> | undefined) => void;
  /** 会话结束后完成的 Promise。 */
  readonly finished: Promise<Readonly<ElementState<T>> | undefined>;
  /** 下一个监听器 ID。 */
  #nextListenerId = 0;
  /** 会话当前状态。 */
  #status: InteractionStatus = 'active';
  /** EditInteractionPort 返回的交互句柄。 */
  #handle: EditInteractionHandle | undefined;
  /** ElementStore 订阅的释放函数。 */
  #unsubscribeStore: (() => void) | undefined;
  /** 保护状态订阅的释放函数。 */
  #unsubscribeProtection: (() => void) | undefined;
  /** 键盘输入订阅释放函数。 */
  #unsubscribeInput: (() => void) | undefined;
  /** View 或字体 revision 变化订阅释放函数。 */
  #unsubscribePresentation: (() => void) | undefined;
  /** 当前编辑提示框句柄。 */
  #tooltip: TooltipViewHandle | undefined;
  /** 当前编辑光标句柄。 */
  #cursor: CursorViewHandle | undefined;
  /** 最近一次命中的编辑锚点。 */
  #hoverAnchor: EditInteractionAnchor | undefined;
  /** Session 打开时读取的 Element 规范状态。 */
  #entryState: Readonly<ElementState<T>> | undefined;
  /** Session 打开时的 Element 修订号；变化即说明发生了外部修改。 */
  #entryRevision: ElementRevision | undefined;
  /** 供 Adapter 预览和命中的 View 投影工作态。 */
  #workingState: ShapeState | undefined;
  /** Session 维护的 Element 规范工作态，完成前不写入 Store。 */
  #workingElementState: ShapeState | undefined;
  /** 最近一次成功渲染对应的控制点拓扑。 */
  #renderedTopology: ControlPointTopology | undefined;
  /** 本次拖拽开始前的 Element 规范工作态。 */
  #dragOrigin: ShapeState | undefined;
  /** 当前拖动控制点索引。 */
  #dragIndex: number | undefined;
  /** 当前拖拽控制点最近一次完成世界放置的坐标。 */
  #dragCoordinate: Coordinate | undefined;
  /** 按完整编辑操作记录的 Element 规范工作态历史。 */
  #history: ShapeState[] = [];
  /** 当前历史索引。 */
  #historyIndex = 0;
  #committing = false;
  /** 是否等待自身提交产生的仓库通知。 */
  #ownCommitNotificationPending = false;
  /** 防止交互 Port 的打开流程重入。 */
  #opening = false;
  #cleanupRunning = false;
  /** 是否已释放交互协调器。 */
  #coordinatorReleased = false;
  /** 是否已通知会话终止。 */
  #terminalNotified = false;

  /**
   * 创建动态编辑会话。
   *
   * @param dependencies ElementStore、ShapeDefinition、交互 Port、目标身份和生命周期回调。
   * @throws `InvalidArgumentError` 目标元素不存在或实例身份无效时抛出。
   */
  constructor(dependencies: EditSessionDependencies) {
    this.#store = dependencies.store;
    this.#definition = dependencies.definition;
    this.#coordinator = dependencies.coordinator;
    this.#port = dependencies.port;
    this.#shapeProjection = dependencies.shapeProjection;
    this.#shapePresentation = dependencies.shapePresentation;
    this.#protection = dependencies.protection ?? unprotectedElementGuard;
    this.elementId = requireElementId(dependencies.elementId);
    const expectedGeneration = dependencies.expectedGeneration ?? dependencies.store.generationOf(this.elementId);
    if (expectedGeneration === undefined) throw new InvalidArgumentError(`Element does not exist: ${this.elementId}`);
    this.#expectedGeneration = expectedGeneration;
    this.#options = dependencies.options;
    this.#input = dependencies.input;
    this.#tooltipPort = dependencies.tooltipPort;
    this.#cursorPort = dependencies.cursorPort;
    this.#errorReporter = dependencies.errorReporter ?? defaultErrorReporter;
    this.#onTerminal = dependencies.onTerminal;
    this.finished = new Promise((resolve) => {
      this.#resolveFinished = resolve;
    });
  }

  /** 正在编辑的元素 ID。 */
  readonly elementId: string;

  /** 返回会话当前状态。 */
  get status(): InteractionStatus {
    return this.#status;
  }

  /** 读取目标 Element，并打开编辑交互 Port。 */
  open(): void {
    this.#assertActive();
    if (this.#handle !== undefined || this.#opening) throw new InvalidArgumentError('Edit session is already open');
    if (!this.#store.isGenerationCurrent(this.elementId, this.#expectedGeneration)) {
      throw new InvalidArgumentError(`Edit target generation changed before open: ${this.elementId}`);
    }
    this.#protection.assertEditable(this.elementId, this.#expectedGeneration);
    const entryRevision = this.#store.revisionOf(this.elementId);
    if (entryRevision === undefined) throw new InvalidArgumentError(`Element does not exist: ${this.elementId}`);
    const entry = this.#store.resolve<T>(this.elementId);
    if (entry === undefined) throw new InvalidArgumentError(`Element does not exist: ${this.elementId}`);
    if (entry.type !== this.#definition.type) throw new InvalidArgumentError('Edit shape definition does not match the target element');
    const viewGeometry = this.#shapeProjection.toViewState(entry.geometry);
    const initialPresentation = this.#shapePresentation.present(this.#definition, viewGeometry, entry.style);
    const controlPoints = this.#shapePresentation
      .describeEdit(this.#definition, initialPresentation.state, entry.style)
      .handles.map(({ coordinate }) => cloneCoordinate(coordinate));
    if (controlPoints.length === 0) throw new InvalidArgumentError(`Shape edit topology has no handles: ${this.#definition.type}`);
    this.#entryState = entry;
    this.#entryRevision = entryRevision;
    this.#opening = true;
    try {
      this.#unsubscribeProtection = this.#protection.subscribe((change) => this.#handleProtectionChange(change));
      this.#protection.assertEditable(this.elementId, this.#expectedGeneration);
      this.#unsubscribeStore = this.#store.subscribe((changes) => this.#handleStoreChanges(changes));
      const handle = this.#port.open(
        {
          elementId: this.elementId,
          controlPoints,
          underlay: this.#options.underlay ?? false
        },
        (event) => this.#handlePortEvent(event)
      );
      this.#handle = handle;
      this.#cursor = this.#cursorPort?.open();
      if (this.#status !== 'active') throw new ObjectDisposedError('Edit session was cancelled while opening');
      const placedState = this.#translateByPlacement(initialPresentation.state, controlPoints, handle.placement.controlPoints);
      const presented = this.#shapePresentation.present(this.#definition, placedState, entry.style);
      this.#workingElementState = freezeShapeState(this.#shapeProjection.toElementState(presented.state, entry.geometry));
      this.#workingState = freezeShapeState(this.#shapeProjection.toViewState(this.#workingElementState));
      this.#history = [this.#workingElementState];
      this.#historyIndex = 0;
      this.#render();
      if (this.#status !== 'active') throw new ObjectDisposedError('Edit session was cancelled while opening');
      const unsubscribePresentation = this.#shapePresentation.subscribe(() => this.#handlePresentationFrame());
      if (typeof unsubscribePresentation !== 'function') throw new InvalidArgumentError('Shape presentation must return a disposer');
      this.#unsubscribePresentation = unsubscribePresentation;
      const unsubscribeInput = this.#input?.on('keydown', (event) => this.#handleKeydown(event));
      if (unsubscribeInput !== undefined && typeof unsubscribeInput !== 'function') {
        throw new InvalidArgumentError('Edit keyboard input must return a disposer');
      }
      this.#unsubscribeInput = unsubscribeInput;
      if (this.#status !== 'active') throw new ObjectDisposedError('Edit session was cancelled while opening');
    } finally {
      this.#opening = false;
      if (this.#status !== 'active') this.#cleanup();
    }
  }

  /** 在打开失败后取消并清理会话。 */
  abortOpen(): void {
    const wasActive = this.#status === 'active';
    if (wasActive) this.#status = 'cancelled';
    this.#cleanup();
    if (wasActive) {
      this.#resolveFinished(undefined);
      this.#listeners.clear();
    }
  }

  /** 把最终工作态一次性提交到 Store，并结束 Session。 */
  finish(): void {
    if (this.#status !== 'active' || this.#committing) return;
    let committed: Readonly<ElementState<T>>;
    try {
      const working = this.#requireWorkingState();
      const canonical = this.#canonicalizeWorkingState(working);
      const completion = this.#definition.tryComplete(canonical as never);
      if (completion.status === 'incomplete') throw new InvalidArgumentError(`Edit result is incomplete for shape: ${this.#definition.type}`);
      const entryGeometry = this.#entryState?.geometry;
      if (entryGeometry === undefined) throw new ObjectDisposedError('Edit interaction is not open');
      const elementGeometry = this.#shapeProjection.toElementState(completion.state, entryGeometry);
      const entryRevision = this.#entryRevision;
      if (entryRevision === undefined) throw new ObjectDisposedError('Edit interaction is not open');
      if (!this.#store.isGenerationCurrent(this.elementId, this.#expectedGeneration) || !this.#store.isRevisionCurrent(this.elementId, entryRevision)) {
        this.#terminate('cancelled', this.#store.get(this.elementId) === undefined ? 'external-remove' : 'external-change');
        return;
      }
      this.#committing = true;
      this.#ownCommitNotificationPending = true;
      committed = this.#store.transaction((transaction) => {
        const current = transaction.get<T>(this.elementId);
        if (current === undefined) throw new InvalidArgumentError(`Element does not exist: ${this.elementId}`);
        if (current.type !== this.#definition.type) throw new InvalidArgumentError('Edit target type changed during the session');
        const updated = transaction.update<T>({ id: this.elementId }, { geometry: elementGeometry });
        const result = updated[0];
        if (result === undefined) throw new InvalidArgumentError(`Element does not exist: ${this.elementId}`);
        return result;
      }).value;
    } catch (error) {
      this.#report(error, 'commit');
      if (this.#status === 'active') this.#terminate('cancelled', 'error');
      return;
    } finally {
      this.#committing = false;
      this.#ownCommitNotificationPending = false;
    }
    if (this.#status !== 'active') return;
    this.#status = 'finished';
    this.#cleanup();
    this.#emit('complete', freeze({ type: 'complete', state: committed }));
    this.#resolveFinished(committed);
    this.#listeners.clear();
  }

  /** 按指定原因取消会话。 */
  cancel(reason: InteractionCancelReason = 'cancelled'): void {
    if (this.#status !== 'active' || this.#committing) return;
    this.#terminate('cancelled', reason);
  }

  /** 销毁当前编辑会话。 */
  destroy(): void {
    if (this.#committing) return;
    if (this.#status === 'active') this.cancel('destroyed');
    else this.#cleanup();
  }

  /** 撤销最近一次编辑操作。 */
  undo(): boolean {
    if (this.#status !== 'active' || this.#historyIndex === 0) return false;
    const nextIndex = this.#historyIndex - 1;
    const nextElementState = this.#history[nextIndex];
    const previousIndex = this.#historyIndex;
    const previousState = this.#workingState;
    const previousElementState = this.#workingElementState;
    const previousDragOrigin = this.#dragOrigin;
    const previousDragIndex = this.#dragIndex;
    this.#historyIndex = nextIndex;
    this.#workingElementState = nextElementState;
    this.#workingState = freezeShapeState(this.#shapeProjection.toViewState(nextElementState));
    this.#clearDrag();
    try {
      this.#render();
    } catch (error) {
      this.#historyIndex = previousIndex;
      this.#workingState = previousState;
      this.#workingElementState = previousElementState;
      this.#dragOrigin = previousDragOrigin;
      this.#dragIndex = previousDragIndex;
      throw error;
    }
    this.#emit('modifying', modifyingEvent(this.#requireWorkingElementState(), 'undo'));
    this.#clearHover();
    return true;
  }

  /** 重做最近一次撤销操作。 */
  redo(): boolean {
    if (this.#status !== 'active' || this.#historyIndex >= this.#history.length - 1) return false;
    const nextIndex = this.#historyIndex + 1;
    const nextElementState = this.#history[nextIndex];
    const previousIndex = this.#historyIndex;
    const previousState = this.#workingState;
    const previousElementState = this.#workingElementState;
    const previousDragOrigin = this.#dragOrigin;
    const previousDragIndex = this.#dragIndex;
    this.#historyIndex = nextIndex;
    this.#workingElementState = nextElementState;
    this.#workingState = freezeShapeState(this.#shapeProjection.toViewState(nextElementState));
    this.#clearDrag();
    try {
      this.#render();
    } catch (error) {
      this.#historyIndex = previousIndex;
      this.#workingState = previousState;
      this.#workingElementState = previousElementState;
      this.#dragOrigin = previousDragOrigin;
      this.#dragIndex = previousDragIndex;
      throw error;
    }
    this.#emit('modifying', modifyingEvent(this.#requireWorkingElementState(), 'redo'));
    this.#clearHover();
    return true;
  }

  /** 订阅编辑会话事件。 */
  on<K extends keyof InternalEditSessionEventMap<T>>(type: K, listener: (event: InternalEditSessionEventMap<T>[K]) => void): () => void {
    if (this.#status !== 'active') throw new ObjectDisposedError('Edit session has finished');
    if (!['modifying', 'complete', 'cancel'].includes(type)) throw new InvalidArgumentError(`Unknown Edit session event: ${String(type)}`);
    if (typeof listener !== 'function') throw new InvalidArgumentError('Edit session listener must be a function');
    let listeners = this.#listeners.get(type);
    if (listeners === undefined) {
      listeners = new Map();
      this.#listeners.set(type, listeners);
    }
    const id = ++this.#nextListenerId;
    listeners.set(id, listener as (event: never) => void);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const current = this.#listeners.get(type);
      current?.delete(id);
      if (current?.size === 0) this.#listeners.delete(type);
    };
  }

  /** 消费右键事件以避免浏览器菜单干扰编辑。 */
  handleContextMenu(): ContextMenuDecision {
    if (this.#status === 'active') this.finish();
    return 'consume';
  }

  /** 将 Adapter 发出的编辑事件分派为 Session 语义操作。 */
  #handlePortEvent(event: Readonly<EditInteractionEvent>): void {
    if (this.#status !== 'active') return;
    try {
      if (event.type === 'pointer-move') {
        this.#hoverAnchor = event.anchor;
        if (event.anchor === undefined) this.#cursor?.reset();
        else this.#cursor?.set('move');
        this.#updateTooltip(event.coordinate, this.#tooltipLines(event.anchor));
      } else if (event.type === 'move-start') {
        this.#startMove(event.anchor);
        this.#hoverAnchor = event.anchor;
        this.#cursor?.set('grabbing');
        this.#updateTooltip(event.coordinate, ['拖拽中…']);
      } else if (event.type === 'move') {
        this.#move(event.anchor, event.coordinate, false);
        this.#updateTooltip(event.coordinate, ['拖拽中…']);
      } else if (event.type === 'move-end') {
        this.#move(event.anchor, event.coordinate, true);
        this.#hoverAnchor = event.anchor;
        this.#cursor?.set('move');
        this.#updateTooltip(event.coordinate, this.#tooltipLines(event.anchor));
      } else if (event.type === 'move-cancel') {
        this.#cancelMove();
        this.#clearHover();
      } else if (event.type === 'insert') {
        this.#insert(event.anchor.index, event.anchor.coordinate);
        this.#clearHover();
      } else if (event.type === 'remove') {
        this.#remove(event.anchor);
        this.#clearHover();
      }
    } catch (error) {
      this.#report(error, 'port-event');
      if (this.#status === 'active') this.#terminate('cancelled', 'error');
    }
  }

  /** 处理撤销、重做、完成和取消快捷键。 */
  #handleKeydown(event: InputEventMap['keydown']): void {
    if (this.#status !== 'active' || event.altKey || (!event.ctrlKey && !event.metaKey)) return;
    const key = event.key.toLowerCase();
    try {
      if (key === 'z') {
        if (event.shiftKey) this.redo();
        else this.undo();
      } else if (key === 'y' && !event.shiftKey) {
        this.redo();
      }
    } catch (error) {
      this.#report(error, 'keyboard');
      if (this.#status === 'active') this.#terminate('cancelled', 'error');
    }
  }

  /** 监测目标元素的外部修改或删除。 */
  #handleStoreChanges(changes: ElementChangeSet): void {
    if (this.#status !== 'active') return;
    const target = changes.changes.find(({ id }) => id === this.elementId);
    if (target === undefined) return;
    if (this.#committing && this.#ownCommitNotificationPending && target.kind === 'update') {
      this.#ownCommitNotificationPending = false;
      return;
    }
    this.#terminate('cancelled', target.kind === 'remove' ? 'external-remove' : 'external-change');
  }

  /** 目标在编辑期间进入保护时立即回滚并结束会话。 */
  #handleProtectionChange(change: ElementProtectionChange): void {
    if (
      this.#status !== 'active' ||
      this.#committing ||
      change.elementId !== this.elementId ||
      change.generation !== this.#expectedGeneration ||
      change.current === undefined
    ) {
      return;
    }
    this.#terminate('cancelled', 'external-change');
  }

  /** 保存控制点拖动的起始状态。 */
  #startMove(anchor: EditControlAnchor): void {
    this.#dragOrigin = this.#requireWorkingElementState();
    this.#dragIndex = anchor.index;
    this.#dragCoordinate = anchor.coordinate;
  }

  /** 根据拖拽坐标更新 Session 工作态，不创建 Store 事务。 */
  #move(anchor: EditControlAnchor, input: Coordinate, end: boolean): void {
    if (this.#dragOrigin === undefined || this.#dragIndex !== anchor.index) throw new InvalidArgumentError('Edit move sequence is not active');
    const state = this.#definition.presentation?.edit === undefined ? this.#requireWorkingState() : this.#shapeProjection.toViewState(this.#dragOrigin);
    const coordinate = this.#placeCoordinate(input, anchor.index);
    const referenceState = this.#requireWorkingElementState();
    const moved = this.#shapePresentation.moveEdit(this.#definition, state, this.#style(), anchor.index, coordinate);
    this.#workingElementState = freezeShapeState(this.#shapeProjection.toElementState(moved, referenceState));
    this.#workingState = freezeShapeState(this.#shapeProjection.toViewState(this.#workingElementState));
    this.#dragCoordinate = coordinate;
    this.#render(end ? undefined : anchor.index);
    if (end) {
      this.#recordHistory();
      this.#clearDrag();
    }
    this.#emit('modifying', modifyingEvent(this.#requireWorkingElementState(), 'move', coordinate));
  }

  /** 放弃当前未完成的拖动。 */
  #cancelMove(): void {
    if (this.#dragOrigin === undefined) return;
    this.#workingElementState = this.#dragOrigin;
    this.#workingState = freezeShapeState(this.#shapeProjection.toViewState(this.#dragOrigin));
    this.#dragOrigin = undefined;
    this.#dragIndex = undefined;
    this.#dragCoordinate = undefined;
    this.#render();
  }

  /** 在指定位置插入控制点。 */
  #insert(index: number, input: Coordinate): void {
    const topology = this.#topology();
    if (topology.insert === undefined) throw new InvalidArgumentError(`Shape does not support control-point insertion: ${this.#definition.type}`);
    const coordinate = this.#placeCoordinate(input, Math.max(0, index - 1));
    const inserted = topology.insert(this.#requireWorkingState() as never, index, coordinate) as ShapeState;
    this.#workingElementState = freezeShapeState(this.#shapeProjection.toElementState(inserted, this.#requireWorkingElementState()));
    this.#workingState = freezeShapeState(this.#shapeProjection.toViewState(this.#workingElementState));
    this.#recordHistory();
    this.#render();
    this.#emit('modifying', modifyingEvent(this.#requireWorkingElementState(), 'insert', coordinate));
  }

  /** 移除指定控制点。 */
  #remove(anchor: EditControlAnchor): void {
    const topology = this.#topology();
    if (!anchor.removable || topology.remove === undefined) throw new InvalidArgumentError(`Shape does not support removing control point ${anchor.index}`);
    const removed = topology.remove(this.#requireWorkingState() as never, anchor.index) as ShapeState;
    this.#workingElementState = freezeShapeState(this.#shapeProjection.toElementState(removed, this.#requireWorkingElementState()));
    this.#workingState = freezeShapeState(this.#shapeProjection.toViewState(this.#workingElementState));
    this.#recordHistory();
    this.#render();
    this.#emit('modifying', modifyingEvent(this.#requireWorkingElementState(), 'remove', cloneCoordinate(anchor.coordinate)));
  }

  /** 通过交互 Port 原子发布工作图形、强调层和锚点。 */
  #render(activeIndex?: number): void {
    const handle = this.#handle;
    const state = this.#requireWorkingState();
    const entry = this.#entryState;
    if (handle === undefined || entry === undefined) throw new ObjectDisposedError('Edit interaction is not open');
    const presented = this.#shapePresentation.present(this.#definition, state, entry.style);
    this.#workingState = freezeShapeState(presented.state);
    this.#workingElementState = freezeShapeState(this.#shapeProjection.toElementState(presented.state, this.#requireWorkingElementState()));
    let description: ControlPointTopology | undefined;
    let activeHandle: ControlPointHandle | undefined;
    if (activeIndex === undefined) {
      description = this.#shapePresentation.describeEdit(this.#definition, presented.state, entry.style);
    } else if (this.#definition.presentation?.edit !== undefined) {
      description = this.#shapePresentation.describeEdit(this.#definition, presented.state, entry.style);
      activeHandle = description.handles.find(({ index }) => index === activeIndex);
    } else {
      const previous = this.#renderedTopology?.handles.find(({ index }) => index === activeIndex);
      const direct = trustedShapeControlPointAt(this.#definition, presented.state as never, activeIndex);
      const coordinate = direct ?? ('controlPoints' in presented.state ? presented.state.controlPoints[activeIndex] : undefined);
      if (previous !== undefined && coordinate !== undefined)
        activeHandle = Object.freeze({ ...previous, coordinate: Object.freeze(cloneCoordinate(coordinate)) });
      else {
        description = this.#shapePresentation.describeEdit(this.#definition, presented.state, entry.style);
        activeHandle = description.handles.find(({ index }) => index === activeIndex);
      }
    }
    if (activeIndex !== undefined && activeHandle === undefined) throw new InvalidArgumentError(`Edit active handle is unavailable: ${activeIndex}`);
    const preview: EditInteractionRenderState = Object.freeze({
      geometry: freezeRenderGeometry(presented.geometry),
      style: entry.style,
      anchors: activeHandle === undefined ? freezeAnchors(description as ControlPointTopology) : freezeActiveAnchor(activeHandle)
    });
    handle.render(preview);
    if (activeIndex === undefined && description !== undefined) this.#renderedTopology = this.#status === 'active' ? description : undefined;
  }

  /** 将输入坐标放置到连续的编辑世界。 */
  #placeCoordinate(coordinate: Coordinate, index: number): Coordinate {
    const state = this.#requireWorkingState();
    const movingReference = this.#dragIndex === index ? this.#dragCoordinate : undefined;
    const handles =
      movingReference === undefined
        ? (this.#renderedTopology?.handles ?? this.#shapePresentation.describeEdit(this.#definition, state, this.#style()).handles)
        : undefined;
    const indexed = handles?.[index];
    const reference = movingReference ?? (indexed?.index === index ? indexed : handles?.find((handle) => handle.index === index))?.coordinate;
    return placeCoordinateInEditWorld(coordinate, reference?.[0] ?? coordinate[0], this.#requireHandle().placement.handoff);
  }

  /** 把进入 Edit 时由 Adapter 选择的统一世界偏移应用到完整 Shape 状态。 */
  #translateByPlacement(state: ShapeState, source: readonly Coordinate[], placed: readonly Coordinate[]): ShapeState {
    if (source.length !== placed.length || source.length === 0) throw new InvalidArgumentError('Edit world placement must preserve every control point');
    const x = placed[0][0] - source[0][0];
    const y = placed[0][1] - source[0][1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new InvalidArgumentError('Edit world placement offset must be finite');
    return this.#translateState(state, x, y);
  }

  /** 通过一个权威编辑 handle 求出世界回交偏移，并整体恢复完整 Shape。 */
  #canonicalizeWorkingState(state: ShapeState): ShapeState {
    const handle = this.#shapePresentation.describeEdit(this.#definition, state, this.#style()).handles[0];
    if (handle === undefined) throw new InvalidArgumentError(`Shape edit topology has no handles: ${this.#definition.type}`);
    const canonical = canonicalizeWorldEdit([handle.coordinate], this.#requireHandle().placement.handoff)[0];
    return this.#translateState(state, canonical[0] - handle.coordinate[0], canonical[1] - handle.coordinate[1]);
  }

  /** 所有位置字段统一委托 ShapeDefinition 平移，避免由派生 handles 反建状态。 */
  #translateState(state: ShapeState, x: number, y: number): ShapeState {
    const translate = this.#definition.translate;
    if (translate === undefined) throw new InvalidArgumentError(`Editable shape does not support whole-state translation: ${this.#definition.type}`);
    return translate(state as never, x, y) as ShapeState;
  }

  /** 返回当前 Element 的不可变样式快照。 */
  #style(): Readonly<ElementState<T>>['style'] {
    const style = this.#entryState?.style;
    if (style === undefined) throw new ObjectDisposedError('Edit interaction is not open');
    return style;
  }

  /** View、rotation 或字体 revision 变化后重建编辑几何和权威 handles。 */
  #handlePresentationFrame(): void {
    if (this.#status !== 'active' || this.#handle === undefined || this.#workingState === undefined) return;
    try {
      this.#render(this.#dragIndex);
    } catch (error) {
      this.#report(error, 'presentation-frame');
      if (this.#status === 'active') this.#terminate('cancelled', 'error');
    }
  }

  /** 将当前图形状态写入编辑历史。 */
  #recordHistory(): void {
    this.#history.splice(this.#historyIndex + 1);
    this.#history.push(this.#requireWorkingElementState());
    this.#historyIndex = this.#history.length - 1;
  }

  /** 创建或更新编辑提示框，并让它跟随当前指针。 */
  #updateTooltip(input: Coordinate, lines: readonly string[]): void {
    const position = cloneCoordinate(input);
    if (this.#tooltip === undefined) {
      if (this.#tooltipPort === undefined) return;
      this.#tooltip = this.#tooltipPort.open({
        ownerId: `edit:${this.elementId}`,
        variant: 'edit',
        position,
        lines: formatTooltipLines(lines),
        offset: [15, -11],
        visible: true
      });
      return;
    }
    this.#tooltip.update({ position, lines: formatTooltipLines(lines) });
  }

  /** 生成基础、悬停控制点和悬停中点对应的提示文字。 */
  #tooltipLines(anchor: EditInteractionAnchor | undefined = this.#hoverAnchor): readonly string[] {
    if (anchor?.kind === 'insertion') return Object.freeze(['按住 Alt 单击添加点']);
    if (anchor?.kind === 'control') {
      return anchor.removable ? Object.freeze(['拖拽控制点编辑图形', '按住 Alt 单击删除点']) : Object.freeze(['拖拽控制点编辑图形']);
    }

    const topology = this.#renderedTopology;
    const canInsert = (topology?.insertions.length ?? 0) > 0;
    const canRemove = topology?.handles.some(({ removable }) => removable) ?? false;
    const lines = ['拖拽控制点进行编辑'];
    if (canInsert && canRemove) lines.push('按住 Alt 单击中点添加点 | 按住 Alt 单击可删除控制点');
    else if (canInsert) lines.push('按住 Alt 单击中点添加点');
    else if (canRemove) lines.push('按住 Alt 单击可删除控制点');
    lines.push('右击退出编辑');
    if (this.#historyIndex > 0) lines.push(`Ctrl+Z 撤销 (${this.#historyIndex})`);
    const redoCount = this.#history.length - this.#historyIndex - 1;
    if (redoCount > 0) lines.push(`Ctrl+Y 重做 (${redoCount})`);
    return Object.freeze(lines);
  }

  /** 刷新当前编辑提示文字。 */
  #refreshTooltip(): void {
    this.#tooltip?.update({ lines: formatTooltipLines(this.#tooltipLines()) });
  }

  /** 清除可能已经失效的悬停锚点并恢复基础提示。 */
  #clearHover(): void {
    this.#hoverAnchor = undefined;
    this.#cursor?.reset();
    this.#refreshTooltip();
  }

  /** 清除当前拖动状态。 */
  #clearDrag(): void {
    this.#dragOrigin = undefined;
    this.#dragIndex = undefined;
    this.#dragCoordinate = undefined;
  }

  /** 获取并校验当前图形的编辑拓扑。 */
  #topology(): ShapeEditTopology {
    const topology = this.#definition.editTopology;
    if (topology === undefined) throw new InvalidArgumentError(`Shape does not support editing: ${this.#definition.type}`);
    return topology as ShapeEditTopology;
  }

  /** 获取当前编辑状态。 */
  #requireWorkingState(): ShapeState {
    if (this.#workingState === undefined) throw new ObjectDisposedError('Edit interaction is not open');
    return this.#workingState;
  }

  /** 获取当前编辑中的元素规范状态。 */
  #requireWorkingElementState(): ShapeState {
    if (this.#workingElementState === undefined) throw new ObjectDisposedError('Edit interaction is not open');
    return this.#workingElementState;
  }

  /** 读取当前 EditInteractionPort 句柄；尚未打开时抛错。 */
  #requireHandle(): EditInteractionHandle {
    if (this.#handle === undefined) throw new ObjectDisposedError('Edit interaction is not open');
    return this.#handle;
  }

  /** 将会话置为终态并发出取消事件。 */
  #terminate(status: Extract<InteractionStatus, 'finished' | 'cancelled'>, reason?: EditCancelReason): void {
    if (this.#status !== 'active') return;
    this.#status = status;
    this.#cleanup();
    if (reason !== undefined) this.#emit('cancel', freeze({ type: 'cancel', reason }));
    this.#resolveFinished(undefined);
    this.#listeners.clear();
  }

  /** 幂等释放交互句柄、订阅、Tooltip、光标所有权和协调器。 */
  #cleanup(): void {
    if (this.#cleanupRunning) return;
    this.#cleanupRunning = true;
    try {
      const handle = this.#handle;
      const unsubscribeStore = this.#unsubscribeStore;
      const unsubscribeProtection = this.#unsubscribeProtection;
      const unsubscribeInput = this.#unsubscribeInput;
      const unsubscribePresentation = this.#unsubscribePresentation;
      const tooltip = this.#tooltip;
      const cursor = this.#cursor;
      try {
        runFinalizers([
          ...(handle === undefined
            ? []
            : [
                () => {
                  handle.destroy();
                  if (this.#handle === handle) {
                    this.#handle = undefined;
                    this.#renderedTopology = undefined;
                  }
                }
              ]),
          ...(unsubscribeStore === undefined
            ? []
            : [
                () => {
                  unsubscribeStore();
                  if (this.#unsubscribeStore === unsubscribeStore) this.#unsubscribeStore = undefined;
                }
              ]),
          ...(unsubscribeProtection === undefined
            ? []
            : [
                () => {
                  unsubscribeProtection();
                  if (this.#unsubscribeProtection === unsubscribeProtection) this.#unsubscribeProtection = undefined;
                }
              ]),
          ...(unsubscribeInput === undefined
            ? []
            : [
                () => {
                  unsubscribeInput();
                  if (this.#unsubscribeInput === unsubscribeInput) this.#unsubscribeInput = undefined;
                }
              ]),
          ...(unsubscribePresentation === undefined
            ? []
            : [
                () => {
                  unsubscribePresentation();
                  if (this.#unsubscribePresentation === unsubscribePresentation) this.#unsubscribePresentation = undefined;
                }
              ]),
          ...(tooltip === undefined
            ? []
            : [
                () => {
                  tooltip.destroy();
                  if (this.#tooltip === tooltip) {
                    this.#tooltip = undefined;
                    this.#hoverAnchor = undefined;
                  }
                }
              ]),
          ...(cursor === undefined
            ? []
            : [
                () => {
                  cursor.destroy();
                  if (this.#cursor === cursor) this.#cursor = undefined;
                }
              ]),
          ...(!this.#coordinatorReleased
            ? [
                () => {
                  this.#coordinator.release(this);
                  this.#coordinatorReleased = true;
                }
              ]
            : [])
        ]);
      } catch (error) {
        this.#report(error, 'cleanup');
      }
      if (
        !this.#opening &&
        this.#handle === undefined &&
        this.#unsubscribeStore === undefined &&
        this.#unsubscribeProtection === undefined &&
        this.#unsubscribeInput === undefined &&
        this.#unsubscribePresentation === undefined &&
        this.#tooltip === undefined &&
        this.#cursor === undefined &&
        this.#coordinatorReleased &&
        !this.#terminalNotified
      ) {
        try {
          this.#onTerminal();
          this.#terminalNotified = true;
        } catch (error) {
          this.#report(error, 'terminal-notification');
        }
      }
    } finally {
      this.#cleanupRunning = false;
    }
  }

  /** 向当前监听器分发会话事件。 */
  #emit<K extends keyof InternalEditSessionEventMap<T>>(type: K, event: InternalEditSessionEventMap<T>[K]): void {
    const listeners = [...(this.#listeners.get(type)?.values() ?? [])];
    for (const listener of listeners) {
      try {
        const result = (listener as (value: InternalEditSessionEventMap<T>[K]) => unknown)(event);
        void Promise.resolve(result).catch((error: unknown) => this.#report(error, `listener:${String(type)}`));
      } catch (error) {
        this.#report(error, `listener:${String(type)}`);
      }
    }
  }

  /** 隔离并上报会话错误。 */
  #report(error: unknown, operation: string): void {
    try {
      const result = (this.#errorReporter as (reportedError: unknown, context: object) => unknown)(error, {
        source: 'EditSession',
        operation
      });
      void Promise.resolve(result).catch(() => undefined);
    } catch {
      // 错误报告器自身失败时不能影响会话生命周期。
    }
  }

  /** 确保编辑会话仍处于活动状态。 */
  #assertActive(): void {
    if (this.#status !== 'active') throw new ObjectDisposedError('Edit session has finished');
  }
}

/** 校验目标元素 ID。 */
function requireElementId(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new InvalidArgumentError('Edit element id must be a non-empty string');
  return value;
}

/** 校验并复制地图坐标。 */
function cloneCoordinate(coordinate: Coordinate): Coordinate {
  if ((coordinate.length !== 2 && coordinate.length !== 3) || !coordinate.every(Number.isFinite)) {
    throw new InvalidArgumentError('Edit coordinates must contain two or three finite numbers');
  }
  return coordinate.length === 3 ? [coordinate[0], coordinate[1], coordinate[2]] : [coordinate[0], coordinate[1]];
}

/** 冻结事件或状态对象。 */
function freezeShapeState(state: ShapeState): ShapeState {
  if (Object.isFrozen(state)) return state;
  if ('controlPoints' in state) {
    for (const coordinate of state.controlPoints) Object.freeze(coordinate);
    Object.freeze(state.controlPoints);
  } else if (state.type === 'circle') {
    Object.freeze(state.center);
  } else if (state.type === 'callout') {
    Object.freeze(state.anchor);
    Object.freeze(state.center);
    Object.freeze(state.size);
  } else {
    Object.freeze(state.poleBase);
    Object.freeze(state.size);
  }
  return Object.freeze(state);
}

function freezeRenderGeometry(geometry: PresentationGeometryState): PresentationGeometryState {
  if (Object.isFrozen(geometry)) return geometry;
  if (geometry.type === 'point') {
    Object.freeze(geometry.coordinates);
  } else if (geometry.type === 'polyline') {
    for (const coordinate of geometry.coordinates) Object.freeze(coordinate);
    Object.freeze(geometry.coordinates);
  } else if (geometry.type === 'polygon') {
    for (const ring of geometry.coordinates) {
      for (const coordinate of ring) Object.freeze(coordinate);
      Object.freeze(ring);
    }
    Object.freeze(geometry.coordinates);
    if (geometry.label !== undefined) {
      Object.freeze(geometry.label.coordinate);
      Object.freeze(geometry.label);
    }
  } else if (geometry.type === 'circle') {
    Object.freeze(geometry.center);
  } else {
    for (const child of geometry.children) freezeRenderGeometry(child);
    Object.freeze(geometry.children);
    if (geometry.label !== undefined) {
      Object.freeze(geometry.label.coordinate);
      Object.freeze(geometry.label);
    }
  }
  return Object.freeze(geometry);
}

function freezeActiveAnchor(handle: Readonly<EditControlAnchor | ControlPointTopology['handles'][number]>): readonly EditInteractionAnchor[] {
  const coordinate = Object.freeze(cloneCoordinate(handle.coordinate));
  return Object.freeze([Object.freeze({ ...handle, kind: 'control' as const, coordinate })]);
}

function freezeAnchors(topology: ControlPointTopology): readonly EditInteractionAnchor[] {
  const anchors = new Array<EditInteractionAnchor>(topology.handles.length + topology.insertions.length);
  let offset = 0;
  for (const anchor of topology.handles) {
    Object.freeze(anchor.coordinate);
    anchors[offset++] = Object.freeze({ ...anchor, kind: 'control' as const });
  }
  for (const anchor of topology.insertions) {
    Object.freeze(anchor.coordinate);
    anchors[offset++] = Object.freeze({ ...anchor, kind: 'insertion' as const });
  }
  return Object.freeze(anchors);
}

function modifyingEvent(
  state: ShapeState,
  operation: InternalEditSessionEventMap['modifying']['operation'],
  coordinate?: Coordinate
): InternalEditSessionEventMap['modifying'] {
  return Object.freeze({
    type: 'modifying',
    state: freezeShapeState(state),
    operation,
    ...(coordinate === undefined ? {} : { coordinate: Object.freeze(coordinate) })
  });
}

function freeze<T>(value: T): T {
  return deepFreeze(cloneCoreState(value));
}

/** 递归冻结普通数据对象。 */
function deepFreeze<T>(value: T, visited = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value) || visited.has(value)) return value;
  visited.add(value);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== undefined && 'value' in descriptor) deepFreeze(descriptor.value, visited);
  }
  return Object.freeze(value);
}
