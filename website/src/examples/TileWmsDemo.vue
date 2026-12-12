<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useEarth, type Earth } from '@vrsim/earth-engine-ol';
import { createConfiguredLayer } from '../config/mapSources';

const target = ref<HTMLDivElement | null>(null);
let earth: Earth | undefined;

// #region tile-wms
function addWms(map: Earth, serviceUrl: string) {
  return createConfiguredLayer(map, () => ({
    kind: 'tile',
    preset: 'tile-wms',
    url: serviceUrl,
    params: { LAYERS: 'basemap:roads', TILED: true },
    serverType: 'geoserver'
  }));
}
// #endregion tile-wms

onMounted(() => {
  if (!target.value) return;
  earth = useEarth({ id: 'docs-tile-wms', target: target.value, view: { center: [0, 0], zoom: 4 }, controls: { zoom: true } });
  addWms(earth, `${import.meta.env.BASE_URL}fixtures/wms-tile.svg`);
});

onBeforeUnmount(() => earth?.destroy());
</script>

<template>
  <div class="example-demo">
    <div ref="target" class="example-stage"></div>
  </div>
</template>
