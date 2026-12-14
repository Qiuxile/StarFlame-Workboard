<template>
  <v-card border class="settings-card rounded-lg mb-4" elevation="2">
    <v-card-item>
      <template #prepend>
        <v-icon class="mr-2" icon="mdi-image" size="large" />
      </template>
      <v-card-title class="text-h6">背景设置</v-card-title>
    </v-card-item>

    <v-card-text>
      <v-list>
        <v-list-item>
          <template #prepend><v-icon class="mr-3" icon="mdi-image-outline" /></template>
          <v-list-item-title>启用自定义背景</v-list-item-title>
          <template #append>
            <v-switch
              :model-value="enabled"
              color="primary"
              density="comfortable"
              hide-details
              inset
              @update:model-value="(v) => update('background.enabled', v)"
            />
          </template>
        </v-list-item>
      </v-list>

      <v-divider class="mb-4" />

      <div class="px-4 pb-4">
        <!-- 预览 -->
        <div class="preview-area mb-6" :style="previewContainerStyle">
          <div class="preview-bg" :style="previewBgStyle" />
          <div class="preview-overlay" :style="previewOverlayStyle" />
          <div class="preview-text">背景预览</div>
        </div>

        <!-- 图片来源 -->
        <div class="d-flex align-center mb-4">
          <v-icon class="mr-2" color="primary">mdi-image-search</v-icon>
          <span class="text-subtitle-1 font-weight-bold">图片来源</span>
        </div>

        <v-btn-toggle v-model="imageSource" class="source-toggle mb-4" color="primary" density="comfortable" mandatory rounded="xl">
          <v-btn prepend-icon="mdi-link-variant" value="url">网络地址</v-btn>
          <v-btn prepend-icon="mdi-upload" value="upload">本地上传</v-btn>
          <v-btn prepend-icon="mdi-image" value="gallery">壁纸图库</v-btn>
          <v-btn prepend-icon="mdi-cached" value="online">在线随机</v-btn>
        </v-btn-toggle>

        <div v-if="imageSource === 'url'" class="mb-4">
          <v-text-field
            :model-value="url"
            clearable
            density="compact"
            hide-details="auto"
            label="图片地址"
            placeholder="https://example.com/background.jpg"
            prepend-inner-icon="mdi-link"
            variant="outlined"
            @update:model-value="(v) => update('background.url', String(v ?? ''))"
          />
        </div>

        <div v-else-if="imageSource === 'upload'" class="mb-4">
          <div
            class="upload-area rounded-xl pa-6 text-center mb-3"
            :class="{ 'upload-hover': isDragging }"
            @dragover.prevent="isDragging = true"
            @dragleave="isDragging = false"
            @drop.prevent="handleDrop"
            @click="triggerFileInput"
          >
            <v-icon class="mb-2" color="primary" size="40">mdi-image-plus</v-icon>
            <div class="text-body-2">点击或拖拽图片到此处上传</div>
            <div class="text-caption text-medium-emphasis mt-1">支持 JPG、PNG、WebP、GIF（最大 10MB，建议小于 2MB）</div>
            <input ref="fileInput" accept="image/*" style="display: none" type="file" @change="handleFileChange" />
          </div>

          <v-alert v-if="uploadWarning" class="mb-2" density="compact" icon="mdi-alert" type="warning" variant="tonal">
            {{ uploadWarning }}
          </v-alert>

          <div v-if="imageData" class="d-flex align-center" style="gap: 8px">
            <v-chip color="success" prepend-icon="mdi-check-circle" size="small">已上传本地图片</v-chip>
            <v-btn color="error" prepend-icon="mdi-delete" size="small" variant="text" @click="update('background.imageData', '')">清除</v-btn>
          </div>
        </div>

        <div v-else-if="imageSource === 'gallery'" class="mb-4">
          <v-list density="compact" class="mb-2 pa-0">
            <v-list-item class="px-0">
              <v-list-item-title>启用壁纸图库</v-list-item-title>
              <v-list-item-subtitle>从下方内置壁纸中选择一张或多张作为背景</v-list-item-subtitle>
              <template #append>
                <v-switch
                  :model-value="galleryConfig.enabled"
                  color="primary"
                  density="comfortable"
                  hide-details
                  inset
                  @update:model-value="(v) => setGallery({ enabled: Boolean(v) })"
                />
              </template>
            </v-list-item>
            <v-list-item class="px-0">
              <v-list-item-title>每天轮换</v-list-item-title>
              <v-list-item-subtitle>开启后在你选中的壁纸里每天自动切换一张</v-list-item-subtitle>
              <template #append>
                <v-switch
                  :model-value="galleryConfig.daily"
                  color="primary"
                  density="comfortable"
                  hide-details
                  inset
                  :disabled="!galleryConfig.enabled || galleryConfig.ids.length < 2"
                  @update:model-value="(v) => setGallery({ daily: Boolean(v) })"
                />
              </template>
            </v-list-item>
          </v-list>

          <div class="d-flex align-center mb-2" style="gap: 8px">
            <v-chip color="primary" size="small" variant="tonal">已选 {{ galleryConfig.ids.length }} 张</v-chip>
            <v-btn
              v-if="galleryConfig.ids.length"
              size="small"
              variant="text"
              prepend-icon="mdi-delete-outline"
              @click="setGallery({ ids: [] })"
            >
              清空
            </v-btn>
            <v-spacer />
            <span v-if="galleryConfig.enabled && !galleryConfig.ids.length" class="text-caption text-warning">请至少选择一张壁纸</span>
          </div>

          <div class="gallery-grid">
            <div
              v-for="item in ALL_WALLPAPERS"
              :key="item.id"
              class="gallery-item"
              :class="{ 'gallery-item--active': galleryConfig.ids.includes(item.id) }"
              :style="{ backgroundImage: 'url(' + item.thumbnail + ')' }"
              :title="item.name + ' · ' + item.category"
              @click="toggleWallpaper(item.id)"
            >
              <v-icon v-if="galleryConfig.ids.includes(item.id)" class="gallery-check" color="white" icon="mdi-check-circle" />
              <span class="gallery-name">{{ item.name }}</span>
            </div>
          </div>
        </div>

        <div v-else class="mb-4">
          <div class="text-caption text-medium-emphasis mb-2">
            选择一个在线图源，大屏每天自动换一张；同一天内保持稳定，点击「换一张」立即随机。
          </div>
          <div class="online-grid">
            <div
              v-for="source in onlineSources"
              :key="source.id"
              class="online-item"
              :class="{ 'online-item--active': activeOnlineSourceId === source.id }"
              @click="selectOnlineSource(source.id)"
            >
              <v-icon class="mb-2" color="primary" icon="mdi-image" size="28" />
              <div class="online-name">{{ source.name }}</div>
              <div class="online-desc">{{ source.description }}</div>
            </div>
          </div>
          <div v-if="activeOnlineSourceId" class="d-flex align-center mt-3" style="gap: 8px">
            <v-chip color="primary" size="small" variant="tonal">当前：{{ activeOnlineSourceName }}</v-chip>
            <v-btn prepend-icon="mdi-cached" size="small" variant="text" @click="shuffleOnline">换一张</v-btn>
          </div>
        </div>

        <v-divider class="my-5" />

        <!-- 毛玻璃效果 -->
        <div class="d-flex align-center mb-4">
          <v-icon class="mr-2" color="blue">mdi-blur</v-icon>
          <span class="text-subtitle-1 font-weight-bold">毛玻璃效果</span>
        </div>

        <div class="mb-4">
          <div class="d-flex justify-space-between align-center mb-1">
            <span class="text-body-2 text-medium-emphasis">模糊幅度</span>
            <span class="text-body-2 font-weight-bold">{{ blur }}px</span>
          </div>
          <v-slider
            :model-value="blur"
            color="primary"
            hide-details
            :max="50"
            :min="0"
            :step="1"
            thumb-label
            @update:model-value="(v) => update('background.blur', Number(v))"
          >
            <template #prepend><v-icon color="grey" size="small">mdi-blur-off</v-icon></template>
            <template #append><v-icon color="primary" size="small">mdi-blur</v-icon></template>
          </v-slider>
        </div>

        <div class="mb-4">
          <div class="d-flex justify-space-between align-center mb-1">
            <span class="text-body-2 text-medium-emphasis">遮罩暗色程度</span>
            <span class="text-body-2 font-weight-bold">{{ opacity }}%</span>
          </div>
          <v-slider
            :model-value="opacity"
            color="blue-grey"
            hide-details
            :max="80"
            :min="0"
            :step="1"
            thumb-label
            @update:model-value="(v) => update('background.opacity', Number(v))"
          >
            <template #prepend><v-icon color="grey" size="small">mdi-brightness-7</v-icon></template>
            <template #append><v-icon color="blue-grey" size="small">mdi-brightness-2</v-icon></template>
          </v-slider>
        </div>

        <v-divider class="my-5" />

        <div class="text-caption text-medium-emphasis mb-3">
          背景图是本机设置：只保存在当前这台设备上，不同步云端。改动即时生效。
        </div>
        <div class="d-flex justify-end" style="gap: 12px">
          <v-btn prepend-icon="mdi-restore" variant="text" @click="resetAll">重置</v-btn>
        </div>
      </div>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  ALL_WALLPAPERS,
  dynamicWallpaperSources,
  ensureWallpaperSources,
  localWallpaperDate,
  onlineWallpaperSource,
  onlineWallpaperToken,
  parseGalleryWallpaperConfig,
  resolveWallpaperSource,
  type DynamicWallpaperSource,
  type GalleryWallpaperConfig,
} from '@/lib/wallpaperSources'

const props = defineProps<{ model: Record<string, unknown> }>()
const emit = defineEmits<{
  update: [key: string, value: unknown]
}>()

const imageSource = ref<'url' | 'upload' | 'gallery' | 'online'>('url')
const onlineSources = ref<DynamicWallpaperSource[]>(dynamicWallpaperSources())
const isDragging = ref(false)

onMounted(async () => {
  // 打开设置页时强制同步一次后台图源，避免沿用本会话早先的旧目录
  onlineSources.value = await ensureWallpaperSources(true)
})
const uploadWarning = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

const enabled = computed(() => Boolean(props.model['background.enabled']))
const url = computed(() => String(props.model['background.url'] ?? ''))
// 已保存过在线随机壁纸时，直接切到「在线随机」页签
if (imageSource.value === 'url' && url.value.startsWith('builtin-wallpaper:online:')) imageSource.value = 'online'

const imageData = computed(() => String(props.model['background.imageData'] ?? ''))
const blur = computed(() => Number(props.model['background.blur'] ?? 10))
const opacity = computed(() => Number(props.model['background.opacity'] ?? 30))

const galleryConfig = computed<GalleryWallpaperConfig>(() => parseGalleryWallpaperConfig(props.model['background.gallery']))

function setGallery(patch: Partial<GalleryWallpaperConfig>): void {
  update('background.gallery', { ...galleryConfig.value, ...patch })
}

function toggleWallpaper(id: string): void {
  const ids = galleryConfig.value.ids.includes(id)
    ? galleryConfig.value.ids.filter(x => x !== id)
    : [...galleryConfig.value.ids, id]
  setGallery({ ids })
}

const activeOnlineSourceId = computed(() => {
  const prefix = 'builtin-wallpaper:online:'
  if (!url.value.startsWith(prefix)) return ''
  return url.value.slice(prefix.length).split(':')[0] ?? ''
})

const activeOnlineSourceName = computed(() => onlineWallpaperSource(activeOnlineSourceId.value)?.name ?? '')

function selectOnlineSource(id: string): void {
  update('background.gallery', { ...galleryConfig.value, enabled: false })
  update('background.enabled', true)
  update('background.url', onlineWallpaperToken(id))
}

function shuffleOnline(): void {
  if (!activeOnlineSourceId.value) return
  update('background.enabled', true)
  update('background.url', onlineWallpaperToken(activeOnlineSourceId.value, String(Date.now())))
}

const previewImage = computed(() => {
  if (galleryConfig.value.enabled && galleryConfig.value.ids.length) {
    const first = ALL_WALLPAPERS.find(w => w.id === galleryConfig.value.ids[0])
    if (first) return first.url
  }
  if (url.value.startsWith('builtin-wallpaper:')) {
    return resolveWallpaperSource(url.value, localWallpaperDate(new Date())).url
  }
  return imageData.value || url.value
})

const previewContainerStyle = computed(() => ({ position: 'relative' as const }))

const previewBgStyle = computed(() => ({
  position: 'absolute' as const,
  inset: '0',
  backgroundImage: previewImage.value ? 'url(' + previewImage.value + ')' : 'linear-gradient(135deg, #4b6cb7, #6a4c93)',
  backgroundSize: 'cover',
  backgroundPosition: 'center',
  filter: 'blur(' + blur.value + 'px)',
  transform: 'scale(1.06)',
}))

const previewOverlayStyle = computed(() => ({
  position: 'absolute' as const,
  inset: '0',
  background: 'rgba(0,0,0,' + opacity.value / 100 + ')',
}))

function update(key: string, value: unknown): void {
  emit('update', key, value)
}

function resetAll(): void {
  update('background.enabled', false)
  update('background.url', '')
  update('background.imageData', '')
  update('background.blur', 10)
  update('background.opacity', 30)
  update('background.gallery', { enabled: false, daily: true, ids: [] })
}

function triggerFileInput(): void {
  fileInput.value?.click()
}

function readFile(file: File): void {
  // 上限 10MB：图片会转成 data URL 存在本机 IndexedDB，太大既占本机存储也拖慢大屏首屏
  if (file.size > 10 * 1024 * 1024) {
    uploadWarning.value = '图片超过 10MB，请压缩后再上传'
    return
  }
  // 2MB 以上仍然允许上传，但提前告知可能卡顿
  uploadWarning.value =
    file.size > 2 * 1024 * 1024
      ? '图片较大（超过 2MB），大屏加载时可能出现卡顿，建议压缩到 2MB 以内'
      : ''
  const reader = new FileReader()
  reader.onload = () => update('background.imageData', String(reader.result ?? ''))
  reader.readAsDataURL(file)
}

function handleFileChange(event: Event): void {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (file) readFile(file)
  target.value = ''
}

function handleDrop(event: DragEvent): void {
  isDragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) readFile(file)
}
</script>

<style scoped>
.source-toggle {
  display: flex;
  flex-wrap: wrap;
  max-width: 100%;
}

.source-toggle :deep(.v-btn) {
  flex: 1 1 auto;
  min-width: 0;
}

/* 窄屏：四个来源按钮改成 2×2 网格，避免最后一个被裁出屏幕 */
@media (max-width: 600px) {
  .source-toggle {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    width: 100%;
  }

  .source-toggle :deep(.v-btn) {
    width: 100%;
    padding-inline: 8px;
    font-size: var(--fs-sm);
  }

  .source-toggle :deep(.v-btn__prepend) {
    margin-inline-end: 4px;
  }

  .source-toggle :deep(.v-btn__prepend .v-icon) {
    font-size: var(--fs-xl);
  }
}

.preview-area {
  height: 140px;
  border-radius: 12px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.preview-text {
  position: relative;
  z-index: 1;
  color: #fff;
  font-size: var(--fs-md);
  opacity: 0.85;
}

.upload-area {
  border: 2px dashed rgba(255, 255, 255, 0.2);
  cursor: pointer;
  transition: all 0.2s ease;
}

.upload-area:hover,
.upload-hover {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.05);
}

.cursor-pointer {
  cursor: pointer;
}

.gallery-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
  max-height: 420px;
  overflow-y: auto;
  padding: 4px;
}

.gallery-item {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  background-size: cover;
  background-position: center;
  cursor: pointer;
  overflow: hidden;
  border: 2px solid transparent;
  transition: border-color 0.15s ease, transform 0.15s ease;
}

.gallery-item:hover {
  transform: scale(1.03);
}

.gallery-item--active {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: 0 0 0 2px rgba(var(--v-theme-primary), 0.35);
}

.gallery-check {
  position: absolute;
  top: 4px;
  right: 4px;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6));
}

.gallery-name {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 2px 6px;
  font-size: var(--fs-2xs);
  line-height: 1.5;
  color: #fff;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.65));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.online-grid {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
}
.online-item {
  border: 2px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  padding: 14px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.online-item:hover {
  border-color: rgb(var(--v-theme-primary));
}
.online-item--active {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.08);
}
.online-name {
  font-weight: 700;
}
.online-desc {
  font-size: var(--fs-xs);
  margin-top: 2px;
  opacity: 0.7;
}
</style>
