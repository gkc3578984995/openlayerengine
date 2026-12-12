<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useEarth, type Earth, type Layer } from '@vrsim/earth-engine-ol';
import { createConfiguredLayer } from '../config/mapSources';

const target = ref<HTMLDivElement | null>(null);
const zoom = ref(10);
const visible = ref(true);
const mode = ref<'bands' | 'single'>('bands');
let earth: Earth | undefined;
let imagery: Layer | undefined;

// #region tile-zoom
function createImagery(map: Earth, selection: 'bands' | 'single') {
  return createConfiguredLayer(map, ({ vector, satellite }) => {
    if (selection === 'single') {
      return { kind: 'tile', preset: 'xyz', minZoom: 10, maxZoom: 20, url: satellite.urlTemplate, attributions: satellite.attributions };
    }
    return {
      kind: 'tile',
      id: 'imagery',
      preset: 'xyz',
      bands: [
        { maxZoom: 10, url: vector.urlTemplate, attributions: vector.attributions },
        { minZoom: 10, maxZoom: 20, url: satellite.urlTemplate, attributions: satellite.attributions }
      ]
    };
  });
}
// #endregion tile-zoom

function switchMode(selection: 'bands' | 'single') {
  if (!earth) return;
  imagery?.remove();
  imagery = createImagery(earth, selection);
  mode.value = selection;
  visible.value = imagery.visible;
}

function toggleImagery() {
  if (!imagery) return;
  if (imagery.visible) imagery.hide();
  else imagery.show();
  visible.value = imagery.visible;
}

const syncZoom = () => {
  zoom.value = earth?.view.getZoom() ?? 10;
};
const selectedSource = computed(() => {
  if (!visible.value) return '图层已隐藏';
  if (zoom.value > 10 && zoom.value <= 20) return '卫星影像';
  if (mode.value === 'bands' && zoom.value <= 10) return '道路底图';
  return '当前范围无影像';
});

onMounted(() => {
  if (!target.value) return;
  earth = useEarth({ id: 'docs-tile-zoom', target: target.value, view: { zoom: 10 }, controls: { zoom: true, attribution: true } });
  earth.view.setCenter(earth.view.toProjectedCoordinates([116.4074, 39.9042]));
  earth.view.olView.on('change:resolution', syncZoom);
  switchMode('bands');
  syncZoom();
});

onBeforeUnmount(() => {
  earth?.view.olView.un('change:resolution', syncZoom);
  earth?.destroy();
});
</script>

<template>
  <div class="example-demo">
    <div class="example-demo__control-panel">
      <div class="example-demo__actions">
        <el-button :aria-pressed="mode === 'bands'" :type="mode === 'bands' ? 'primary' : 'default'" @click="switchMode('bands')">两段影像</el-button>
        <el-button :aria-pressed="mode === 'single'" :type="mode === 'single' ? 'primary' : 'default'" @click="switchMode('single')">仅近景影像</el-button>
        <el-button @click="toggleImagery">{{ visible ? '隐藏图层' : '显示图层' }}</el-button>
      </div>
      <div class="example-demo__actions">
        <el-button v-for="level in [10, 10.1, 20, 21]" :key="level" @click="earth?.view.setZoom(level)">缩放到 {{ level }}</el-button>
      </div>
      <p>视图缩放 {{ Number(zoom.toFixed(2)) }} · {{ selectedSource }}</p>
    </div>
    <div ref="target" class="example-stage"></div>
  </div>
</template>
