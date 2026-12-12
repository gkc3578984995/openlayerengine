import TileSource from 'ol/source/Tile.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import type { PublicLayerSpec } from '../../src/facade/types.js';

declare const tileSource: TileSource;

const valid: PublicLayerSpec[] = [
  { kind: 'vector' },
  { kind: 'vector', id: 'business', visible: false, opacity: 0, zIndex: 2, wrapX: false, declutter: true },
  { kind: 'tile', preset: 'osm' },
  { kind: 'tile', preset: 'xyz', url: 'https://example.test/{z}/{x}/{y}.png', attributions: ['example'] },
  { kind: 'tile', preset: 'xyz', tileUrlFunction: ([z, x, y]) => `${z}/${x}/${y}` },
  { kind: 'tile', preset: 'compact-xyz', baseUrl: 'https://example.test/tiles' },
  { kind: 'tile', source: tileSource },
  { kind: 'tile', source: tileSource, ownership: 'earth' },
  { kind: 'tile', preset: 'osm', minZoom: -1 },
  {
    kind: 'tile',
    preset: 'xyz',
    maxZoom: 12.5,
    bands: [
      { url: 'x', maxZoom: 10 },
      { url: 'y', minZoom: 10, attributions: ['provider'] }
    ]
  },
  { kind: 'tile', preset: 'tile-wms', url: '/wms', params: { LAYERS: 'roads', TILED: true }, serverType: 'geoserver', maxZoom: 12 },
  { kind: 'tile', source: tileSource, minZoom: 0 },
  { kind: 'native', layer: new VectorLayer({ source: new VectorSource() }) },
  { kind: 'native', id: 'native', layer: new VectorLayer({ source: new VectorSource() }), ownership: 'earth' }
];

void valid;

// @ts-expect-error 分段与顶层地址互斥。
const bandUrl: PublicLayerSpec = { kind: 'tile', preset: 'xyz', url: 'x', bands: [{ url: 'x' }] };
// @ts-expect-error 分段署名位于对应的分段上。
const bandAttribution: PublicLayerSpec = { kind: 'tile', preset: 'xyz', bands: [{ url: 'x' }], attributions: 'provider' };
// @ts-expect-error WMS 参数需要 LAYERS。
const wmsParams: PublicLayerSpec = { kind: 'tile', preset: 'tile-wms', url: '/wms', params: {} };
// @ts-expect-error 省略缩放下界与显式传入 undefined 的含义不同。
const undefinedZoom: PublicLayerSpec = { kind: 'tile', preset: 'osm', minZoom: undefined };
void [bandUrl, bandAttribution, wmsParams, undefinedZoom];

// @ts-expect-error native layers require a layer
const missingNativeLayer: PublicLayerSpec = { kind: 'native' };
// @ts-expect-error xyz requires exactly one URL mechanism
const emptyXyz: PublicLayerSpec = { kind: 'tile', preset: 'xyz' };
// @ts-expect-error xyz cannot mix URL mechanisms
const mixedXyz: PublicLayerSpec = { kind: 'tile', preset: 'xyz', url: 'x', tileUrlFunction: () => 'y' };
// @ts-expect-error compact-xyz requires baseUrl
const emptyCompact: PublicLayerSpec = { kind: 'tile', preset: 'compact-xyz' };
// @ts-expect-error OSM does not accept url
const osmUrl: PublicLayerSpec = { kind: 'tile', preset: 'osm', url: 'x' };
// @ts-expect-error OSM does not accept a custom source
const osmSource: PublicLayerSpec = { kind: 'tile', preset: 'osm', source: tileSource };
// @ts-expect-error vector layers never accept a source
const vectorSource: PublicLayerSpec = { kind: 'vector', source: tileSource };
// @ts-expect-error ownership belongs only to user native resources
const ownedPreset: PublicLayerSpec = { kind: 'tile', preset: 'osm', ownership: 'earth' };
// @ts-expect-error exact optional properties reject explicit undefined
const undefinedWrapX: PublicLayerSpec = { kind: 'vector', wrapX: undefined };
// @ts-expect-error exact optional properties reject explicit undefined
const undefinedOwnership: PublicLayerSpec = { kind: 'native', layer: new VectorLayer({}), ownership: undefined };

void [missingNativeLayer, emptyXyz, mixedXyz, emptyCompact, osmUrl, osmSource, vectorSource, ownedPreset, undefinedWrapX, undefinedOwnership];
