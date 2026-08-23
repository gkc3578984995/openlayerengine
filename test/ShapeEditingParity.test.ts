import { describe, expect, it, vi } from 'vitest';
import { identityShapeProjection } from './helpers/shapeProjection.js';
import { testShapePresentation } from './helpers/shapePresentation.js';
import { basicShapeDefinitions } from '../src/builtins/shapes/basic.js';
import { plotShapeDefinitions } from '../src/builtins/shapes/plot/index.js';
import type { Coordinate } from '../src/core/common/types.js';
import type { PreparedWorldEdit } from '../src/core/common/worldWrap.js';
import { ElementStore } from '../src/core/element/ElementStore.js';
import type { DrawInteractionPort } from '../src/core/ports/DrawInteractionPort.js';
import type {
  EditInteractionEvent,
  EditInteractionHandle,
  EditInteractionPort,
  EditInteractionRenderState,
  EditInteractionSpec
} from '../src/core/ports/EditInteractionPort.js';
import { ShapeRegistry } from '../src/core/shape/ShapeRegistry.js';
import { shapeTypes, type ShapeState, type ShapeType } from '../src/core/shape/types.js';
import type { ElementStyleState } from '../src/core/style/types.js';
import { DrawService } from '../src/services/draw/DrawService.js';
import { InteractionCoordinator } from '../src/services/events/InteractionCoordinator.js';
import { StyleService } from '../src/services/style/StyleService.js';
import { coversCapabilities } from './fixtures/capabilityCoverage.js';

const style: ElementStyleState = {
  symbol: { type: 'circle', radius: 5, fill: { type: 'solid', color: '#3366ff' } },
  strokes: [{ color: '#3366ff', width: 2 }],
  fill: { type: 'solid', color: 'rgba(51, 102, 255, 0.2)' },
  text: { text: 'Callout', maxWidth: 120 }
};

const representativePoints = {
  point: [[1, 2]],
  polyline: [
    [0, 0],
    [4, 2]
  ],
  polygon: [
    [0, 0],
    [4, 0],
    [2, 3]
  ],
  circle: [
    [0, 0],
    [2, 0]
  ],
  ellipse: [
    [0, 0],
    [4, 2]
  ],
  callout: [
    [0, 0],
    [4, 2]
  ],
  'rectangle-flag': [
    [0, 0],
    [80, -100]
  ],
  'triangle-flag': [
    [0, 0],
    [-80, -100]
  ],
  'attack-arrow': [
    [0, 0],
    [2, 0],
    [3, 3],
    [5, 4]
  ],
  'tailed-attack-arrow': [
    [0, 0],
    [2, 0],
    [3, 3],
    [5, 4]
  ],
  'fine-arrow': [
    [0, 0],
    [4, 3]
  ],
  'tailed-squad-combat-arrow': [
    [0, 0],
    [4, 3]
  ],
  'assault-direction-arrow': [
    [0, 0],
    [4, 3]
  ],
  'double-arrow': [
    [0, 0],
    [4, 0],
    [3, 3],
    [1, 3]
  ],
  rectangle: [
    [0, 0],
    [4, 3]
  ],
  triangle: [
    [0, 0],
    [4, 0],
    [2, 3]
  ],
  'equilateral-triangle': [
    [0, 0],
    [4, 0]
  ],
  'assemble-polygon': [
    [0, 0],
    [2, 3],
    [4, 0]
  ],
  'closed-curve-polygon': [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3]
  ],
  sector: [
    [0, 0],
    [4, 0],
    [0, 4]
  ],
  'lune-polygon': [
    [0, 0],
    [4, 0],
    [2, 3]
  ],
  'lune-polyline': [
    [0, 0],
    [4, 0],
    [2, 3]
  ],
  'curve-polyline': [
    [0, 0],
    [2, 3],
    [4, 0]
  ]
} satisfies Record<ShapeType, readonly Coordinate[]>;

class FakeEditPort implements EditInteractionPort {
  readonly renders: Readonly<EditInteractionRenderState>[] = [];
  readonly destroy = vi.fn();
  listener: ((event: Readonly<EditInteractionEvent>) => void) | undefined;
  spec: Readonly<EditInteractionSpec> | undefined;
  placement: PreparedWorldEdit | undefined;

  open(spec: Readonly<EditInteractionSpec>, listener: (event: Readonly<EditInteractionEvent>) => void): EditInteractionHandle {
    this.spec = spec;
    this.listener = listener;
    const placement =
      this.placement ??
      Object.freeze({
        controlPoints: spec.controlPoints.map((coordinate) => [...coordinate] as Coordinate),
        handoff: Object.freeze({ kind: 'identity' as const })
      });
    return {
      placement,
      render: (state) => this.renders.push(state),
      destroy: this.destroy
    };
  }
}

function completeRepresentative(shapes: ShapeRegistry, type: ShapeType): ShapeState {
  const definition = shapes.get(type);
  const draft = definition.createDraft(representativePoints[type]);
  if (draft === undefined) throw new Error(`${type} representative draft is unavailable`);
  const materialized = testShapePresentation.materialize(definition, draft);
  const presented = testShapePresentation.present(definition, materialized, style);
  const completion = definition.tryComplete(presented.state as never);
  if (completion.status === 'incomplete') throw new Error(`${type} representative draft is incomplete`);
  return definition.clone(completion.state as never) as ShapeState;
}

describe('Shape editing parity', () => {
  coversCapabilities(
    'edit-shape-point',
    'edit-shape-polyline',
    'edit-shape-polygon',
    'edit-shape-circle',
    'edit-shape-ellipse',
    'edit-shape-attack-arrow',
    'edit-shape-tailed-attack-arrow',
    'edit-shape-fine-arrow',
    'edit-shape-tailed-squad-combat-arrow',
    'edit-shape-assault-direction-arrow',
    'edit-shape-double-arrow',
    'edit-shape-rectangle',
    'edit-shape-triangle',
    'edit-shape-equilateral-triangle',
    'edit-shape-assemble-polygon',
    'edit-shape-closed-curve-polygon',
    'edit-shape-sector',
    'edit-shape-lune-polygon',
    'edit-shape-lune-polyline',
    'edit-shape-curve-polyline'
  );

  it.each(shapeTypes)('edits %s through its registered semantic definition in one commit', async (type) => {
    const shapes = new ShapeRegistry([...basicShapeDefinitions, ...plotShapeDefinitions]);
    const definition = shapes.get(type);
    expect(definition.capabilities.has('edit')).toBe(true);
    const geometry = completeRepresentative(shapes, type);
    const presented = testShapePresentation.present(definition, geometry, style);
    const description = testShapePresentation.describeEdit(definition, presented.state, style);
    const store = new ElementStore(shapes);
    const id = `edit-parity-${type}`;
    const original = store.add({
      id,
      type,
      geometry,
      style,
      data: { shape: type },
      module: 'shape-editing-parity',
      layerId: 'edit-layer',
      visible: false
    });
    const port = new FakeEditPort();
    const service = new DrawService({
      store,
      shapes,
      shapeProjection: identityShapeProjection,
      shapePresentation: testShapePresentation,
      styles: new StyleService(store),
      coordinator: new InteractionCoordinator(),
      drawPort: {} as DrawInteractionPort,
      editPort: port,
      defaultStyle: () => style
    });
    const session = service.edit(id);

    const expectedControlPoints = [...description.handles].sort((left, right) => left.index - right.index).map(({ coordinate }) => coordinate);
    expect(port.spec).toEqual({ elementId: id, controlPoints: expectedControlPoints, underlay: false });
    expect(port.renders).toHaveLength(1);
    expect(port.renders[0]).toEqual({
      geometry: presented.geometry,
      style,
      anchors: [
        ...description.handles.map((anchor) => ({ ...anchor, kind: 'control' })),
        ...description.insertions.map((anchor) => ({ ...anchor, kind: 'insertion' }))
      ]
    });

    const transaction = vi.spyOn(store, 'transaction');
    session.finish();

    expect(session.status).toBe('finished');
    expect(port.destroy).toHaveBeenCalledOnce();
    expect(transaction).toHaveBeenCalledOnce();
    const final = store.get(id);
    expect(final).toEqual({ ...original, geometry: presented.state });
    expect(final?.geometry).toEqual(presented.state);
    expect(definition.isComplete(final?.geometry as never)).toBe(true);
    expect(testShapePresentation.present(definition, final!.geometry, style).geometry).toEqual(presented.geometry);
    expect(testShapePresentation.describeEdit(definition, final!.geometry, style)).toEqual(description);
    await expect(session.finished).resolves.toEqual(final);
  });

  it.each([
    ['polyline', { kind: 'open' }],
    ['curve-polyline', { kind: 'open' }],
    ['polygon', { kind: 'closed', rings: 'outer', seam: 'preserve-spacing' }]
  ] as const)('preserves complete linework while %s edit anchors remain purely topological', async (type, contour) => {
    const shapes = new ShapeRegistry([...basicShapeDefinitions, ...plotShapeDefinitions]);
    const definition = shapes.get(type);
    const topology = definition.editTopology;
    if (topology === undefined) throw new Error(`${type} edit topology is unavailable`);
    const geometry = completeRepresentative(shapes, type);
    const lineworkStyle: ElementStyleState = {
      linework: {
        tracks: [{ offset: 0, stroke: { color: '#f00', width: 2, lineDash: [8, 6] } }],
        decorations: [
          {
            placement: { kind: 'repeat', spacing: 24 },
            sequence: [
              {
                primitives: [{ type: 'segment', from: [0, -5], to: [0, 5], stroke: { color: '#f00', width: 1 } }]
              }
            ]
          }
        ],
        contour
      }
    };
    const store = new ElementStore(shapes);
    const id = `linework-edit-${type}`;
    store.add({ id, type, geometry, style: lineworkStyle, data: {}, module: 'linework-edit', layerId: 'edit-layer', visible: true });
    const port = new FakeEditPort();
    const service = new DrawService({
      store,
      shapes,
      shapeProjection: identityShapeProjection,
      shapePresentation: testShapePresentation,
      styles: new StyleService(store),
      coordinator: new InteractionCoordinator(),
      drawPort: {} as DrawInteractionPort,
      editPort: port,
      defaultStyle: () => lineworkStyle
    });
    const session = service.edit(id);
    const description = topology.describe(geometry as never);

    expect(port.renders[0]?.style).toEqual(lineworkStyle);
    expect(port.renders[0]?.anchors).toHaveLength(description.handles.length + description.insertions.length);
    expect(port.renders[0]?.anchors.every(({ kind }) => kind === 'control' || kind === 'insertion')).toBe(true);

    session.finish();
    expect(store.get(id)?.style).toEqual(lineworkStyle);
    expect(port.destroy).toHaveBeenCalledOnce();
    await expect(session.finished).resolves.toMatchObject({ id, style: lineworkStyle });
  });
});
