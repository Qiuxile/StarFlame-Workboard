<template>
  <settings-card
    icon="mdi-weather-partly-cloudy"
    subtitle="看板天气地区：优先自动定位，失败时回退默认城市；也可以手动搜索并保存，只对本机生效"
    title="天气地区"
  >
    <v-list-item class="px-0" data-setting-key="weather.location">
      <template #prepend>
        <v-icon class="mr-3" icon="mdi-map-marker" />
      </template>
      <v-list-item-title>当前地区</v-list-item-title>
      <v-list-item-subtitle>
        {{ currentLabel }}
        <v-chip class="ml-2" density="comfortable" size="x-small" variant="tonal">{{ sourceText }}</v-chip>
      </v-list-item-subtitle>
      <template #append>
        <v-btn
          :loading="resetting || loc.locating.value"
          prepend-icon="mdi-crosshairs-gps"
          size="small"
          variant="tonal"
          @click="resetToAuto"
        >
          恢复自动定位
        </v-btn>
      </template>
    </v-list-item>

    <v-alert v-if="loc.hint.value" class="mt-2" density="compact" type="warning" variant="tonal">
      {{ loc.hint.value }}
    </v-alert>
    <v-alert v-if="insecure" class="mt-2" density="compact" type="info" variant="tonal">
      当前页面不是 HTTPS，浏览器会拒绝定位请求；请手动搜索城市，或通过 https 访问后再试自动定位。
    </v-alert>

    <v-divider class="my-3" />

    <v-text-field
      v-model="keyword"
      clearable
      density="comfortable"
      hide-details="auto"
      label="搜索城市"
      :loading="searching"
      placeholder="输入城市或区县名，如「天河」"
      prepend-inner-icon="mdi-magnify"
      variant="outlined"
      @update:model-value="onKeywordInput"
    />

    <div v-if="searching" class="mt-3">
      <v-progress-linear color="primary" indeterminate />
    </div>
    <v-list v-else-if="results.length" class="weather-results mt-2" density="compact">
      <v-list-item
        v-for="item in results"
        :key="item.id"
        class="weather-result"
        :subtitle="[item.adm1, item.adm2].filter(Boolean).join(' ') || '—'"
        :title="item.name"
        @click="choose(item)"
      >
        <template #append>
          <v-icon icon="mdi-chevron-right" size="small" />
        </template>
      </v-list-item>
    </v-list>
    <p v-else-if="searched && keyword.trim()" class="text-body-2 text-medium-emphasis mt-3" role="status">
      {{ searchError || '没有找到匹配的城市，换个关键词试试。' }}
    </p>

    <template #actions>
      <span class="text-caption text-medium-emphasis">
        「恢复自动定位」会清除手动选择并按当前网络重新定位。
      </span>
    </template>
  </settings-card>

  <v-snackbar v-model="snack.show" :color="snack.color" timeout="2400">{{ snack.text }}</v-snackbar>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { fetchWeather } from '@/lib/weatherRequests'
import { useWeatherLocation } from '@/lib/useWeatherLocation'
import { locationLabel, watchWeatherLocationChanges, type WeatherLocation } from '@/lib/weatherLocation'
import SettingsCard from './SettingsCard.vue'

const loc = useWeatherLocation()
const keyword = ref('')
const searching = ref(false)
const searched = ref(false)
const searchError = ref('')
const results = ref<WeatherLocation[]>([])
const resetting = ref(false)
const snack = reactive({ show: false, text: '', color: 'success' })

let debounceTimer: number | undefined
let stopLocationWatch: (() => void) | undefined

const currentLabel = computed(() => {
  // 定位最长 10 秒：期间直接说「正在定位」，别先展示一个马上要变的地区
  if (loc.locating.value) return '正在定位…'
  return locationLabel(loc.location.value)
})
const sourceText = computed(() => {
  if (loc.locating.value) return '自动定位中'
  if (loc.source.value === 'saved') return '手动选择'
  if (loc.source.value === 'geo') return '自动定位'
  return '默认地区'
})
const insecure = computed(() => {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  const local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  return window.isSecureContext === false && !local
})

function onKeywordInput(value: string): void {
  window.clearTimeout(debounceTimer)
  searchError.value = ''
  const query = value.trim()
  if (!query) {
    results.value = []
    searched.value = false
    searching.value = false
    return
  }
  // 500ms 防抖：输入过程中不请求后端，避免打满 GeoAPI 额度
  debounceTimer = window.setTimeout(() => void search(query), 500)
}

async function search(query: string): Promise<void> {
  searching.value = true
  searched.value = false
  searchError.value = ''
  try {
    results.value = await fetchWeather<WeatherLocation[]>('/weather/search-city', { keyword: query })
    searched.value = true
  } catch {
    results.value = []
    searched.value = true
    searchError.value = '城市搜索失败，请检查网络后重试。'
  } finally {
    searching.value = false
  }
}

function choose(item: WeatherLocation): void {
  loc.setLocation(item)
  keyword.value = ''
  results.value = []
  searched.value = false
  snack.text = '已保存地区：' + locationLabel(item)
  snack.color = 'success'
  snack.show = true
}

async function resetToAuto(): Promise<void> {
  resetting.value = true
  try {
    await loc.resetToAuto()
    if (loc.source.value === 'default') {
      snack.text = loc.hint.value || '未能获取定位，已为您展示默认地区。'
      snack.color = 'warning'
    } else {
      snack.text = '已切换为自动定位：' + locationLabel(loc.location.value)
      snack.color = 'success'
    }
    snack.show = true
  } finally {
    resetting.value = false
  }
}

onMounted(() => {
  // 设置页首次进入也走一遍完整解析：没有保存过就顺手申请定位，展示真实当前地区
  void loc.resolve()
  // 其它窗口/标签页改了地区时，标签跟着变，避免显示的和实际保存的不一致
  stopLocationWatch = watchWeatherLocationChanges(() => {
    loc.refreshFromStorage()
  })
})

onBeforeUnmount(() => {
  stopLocationWatch?.()
  window.clearTimeout(debounceTimer)
})
</script>

<style scoped>
.weather-results {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 10px;
  max-height: 260px;
  overflow-y: auto;
}

.weather-result {
  cursor: pointer;
}
</style>
