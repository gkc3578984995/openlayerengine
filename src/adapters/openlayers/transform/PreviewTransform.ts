import type { Coordinate } from '../../../core/common/types.js';
import { calculateRenderGeometryExtent, type RenderGeometryExtent } from '../../../core/shape/geometryDetails.js';
import type { PresentationGeometryState, RenderGeometryState } from '../../../core/shape/types.js';

/** Transform 预览几何的二维外接范围。 */
export type TransformExtent = RenderGeometryExtent;

/** 计算渲染几何的外接范围。 */
export function renderExtent(geometry: PresentationGeometryState): TransformExtent {
  if (geometry.type === 'geometry-collection') {
    const extents = geometry.children.map(calculateRenderGeometryExtent);
    return Object.freeze([
      Math.min(...extents.map((extent) => extent[0])),
      Math.min(...extents.map((extent) => extent[1])),
      Math.max(...extents.map((extent) => extent[2])),
      Math.max(...extents.map((extent) => extent[3]))
    ]);
  }
  return calculateRenderGeometryExtent(geometry);
}

/** 计算范围中心坐标。 */
export function extentCenter(extent: TransformExtent): Coordinate {
  return Object.freeze([(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2]);
}

/** 平移完整渲染几何。 */
export function translateRenderGeometry(geometry: PresentationGeometryState, x: number, y: number): PresentationGeometryState {
  if (geometry.type === 'geometry-collection') {
    return Object.freeze({
      type: geometry.type,
      children: Object.freeze(geometry.children.map((child) => translateRenderGeometry(child, x, y) as RenderGeometryState)),
      ...(geometry.label === undefined
        ? {}
        : {
            label: Object.freeze({
              coordinate: translate(geometry.label.coordinate, x, y),
              text: geometry.label.text,
              ...(geometry.label.visualScale === undefined ? {} : { visualScale: geometry.label.visualScale })
            })
          })
    });
  }
  if (geometry.type === 'point') return Object.freeze({ type: 'point', coordinates: translate(geometry.coordinates, x, y) });
  if (geometry.type === 'circle') return Object.freeze({ type: 'circle', center: translate(geometry.center, x, y), radius: geometry.radius });
  if (geometry.type === 'polyline') {
    return Object.freeze({ type: 'polyline', coordinates: Object.freeze(geometry.coordinates.map((coordinate) => translate(coordinate, x, y))) });
  }
  return Object.freeze({
    type: 'polygon',
    coordinates: Object.freeze(geometry.coordinates.map((ring) => Object.freeze(ring.map((coordinate) => translate(coordinate, x, y))))),
    ...(geometry.label === undefined
      ? {}
      : {
          label: Object.freeze({
            coordinate: translate(geometry.label.coordinate, x, y),
            text: geometry.label.text,
            ...(geometry.label.visualScale === undefined ? {} : { visualScale: geometry.label.visualScale })
          })
        })
  });
}

/** 平移平面坐标，同时原样保留可选高度。 */
function translate(coordinate: Coordinate, x: number, y: number): Coordinate {
  return coordinate.length === 3 ? [coordinate[0] + x, coordinate[1] + y, coordinate[2]] : [coordinate[0] + x, coordinate[1] + y];
}
