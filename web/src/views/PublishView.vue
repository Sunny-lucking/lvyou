<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { PlaceItem, RouteResult, Scene, Stop, TravelMode } from '@/types';
import { MODE_META, MODE_ORDER, formatDistance, formatDuration } from '@/lib/mode';
import { compressImage, isTouchDevice } from '@/lib/image';
import CoverArt from '@/components/CoverArt.vue';
import RouteMap from '@/components/RouteMap.vue';
import AppIcon from '@/components/AppIcon.vue';
import ModeIcon from '@/components/ModeIcon.vue';

const router = useRouter();

interface DraftStop extends Stop {
  key: string;
}

const PRESET_TAGS = [
  '城市漫步', '自驾', '骑行', '海岛', '徒步', '美食',
  '夜景', '公共交通', '湖泊', '沙漠', '亲子', '露营',
];

const SCENES: { key: Scene; label: string }[] = [
  { key: 'city', label: '城市' },
  { key: 'lake', label: '湖泊' },
  { key: 'sea', label: '海边' },
  { key: 'mountain', label: '山野' },
  { key: 'desert', label: '沙漠' },
];

const form = reactive({
  title: '',
  content: '',
  city: '',
  duration: '',
  budget: '',
  bestSeason: '',
  scene: 'city' as Scene,
  mode: 'walking' as TravelMode,
  tags: [] as string[],
});

const MAX_IMAGES = 20;
const images = ref<string[]>([]);
const coverUrl = computed(() => images.value[0] || '');
const dragIndex = ref<number | null>(null);

/* 移动端交互状态 */
const touch = isTouchDevice();
const addSheet = ref(false);
const tileSheet = ref<number | null>(null);
const previewIndex = ref<number | null>(null);
const uploadProgress = ref({ done: 0, total: 0 });
const cameraInput = ref<HTMLInputElement | null>(null);
const albumInput = ref<HTMLInputElement | null>(null);

const stops = ref<DraftStop[]>([]);
/** 每一段的交通方式，长度 = stops.length - 1 */
const legModes = ref<TravelMode[]>([]);
const customTag = ref('');
const errors = ref<string[]>([]);
const submitting = ref(false);
const uploading = ref(false);
const remaining = computed(() => MAX_IMAGES - images.value.length);

function syncLegModes() {
  const need = Math.max(0, stops.value.length - 1);
  const next = legModes.value.slice(0, need);
  while (next.length < need) next.push(form.mode);
  legModes.value = next;
}

function setAllModes(mode: TravelMode) {
  form.mode = mode;
  legModes.value = legModes.value.map(() => mode);
}

/* ---------------- 地点搜索 ---------------- */
const placeKeyword = ref('');
const placeResults = ref<PlaceItem[]>([]);
const searching = ref(false);
let searchTimer: number | undefined;

watch(placeKeyword, (kw) => {
  window.clearTimeout(searchTimer);
  if (!kw.trim()) {
    placeResults.value = [];
    return;
  }
  searchTimer = window.setTimeout(async () => {
    searching.value = true;
    try {
      const res = await api.places(kw.trim(), form.city);
      placeResults.value = res.items;
    } catch {
      placeResults.value = [];
    } finally {
      searching.value = false;
    }
  }, 260);
});

function addPlace(item: PlaceItem) {
  stops.value.push({
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: item.name,
    lng: item.lng,
    lat: item.lat,
    note: '',
    city: item.city,
  });
  if (!form.city && item.city) form.city = item.city;
  placeKeyword.value = '';
  placeResults.value = [];
  syncLegModes();
}

function removeStop(i: number) {
  stops.value.splice(i, 1);
  syncLegModes();
}

function moveStop(i: number, dir: -1 | 1) {
  const j = i + dir;
  if (j < 0 || j >= stops.value.length) return;
  const arr = stops.value;
  [arr[i], arr[j]] = [arr[j], arr[i]];
}

/* ---------------- 图片（最多 20 张） ---------------- */
function openAddSheet() {
  if (remaining.value <= 0) {
    errors.value = [`最多 ${MAX_IMAGES} 张图片`];
    return;
  }
  errors.value = [];
  // 桌面端直接开文件选择；手机端先让用户选「拍照 / 相册」
  if (touch) addSheet.value = true;
  else albumInput.value?.click();
}

function pickFromCamera() {
  addSheet.value = false;
  cameraInput.value?.click();
}

function pickFromAlbum() {
  addSheet.value = false;
  albumInput.value?.click();
}

async function onPickFiles(e: Event) {
  const input = e.target as HTMLInputElement;
  const picked = Array.from(input.files || []);
  input.value = '';
  if (!picked.length) return;

  const room = remaining.value;
  if (room <= 0) {
    errors.value = [`最多 ${MAX_IMAGES} 张图片`];
    return;
  }

  const files = picked.slice(0, room);
  errors.value =
    picked.length > room
      ? [`最多 ${MAX_IMAGES} 张，已忽略多选的 ${picked.length - room} 张`]
      : [];

  uploading.value = true;
  uploadProgress.value = { done: 0, total: files.length };

  // 逐张压缩 + 上传：手机上内存更稳，也能显示进度
  for (const file of files) {
    try {
      const compressed = await compressImage(file);
      const res = await api.upload(compressed);
      images.value.push(res.url);
    } catch (err) {
      errors.value = [(err as Error).message];
      break;
    }
    uploadProgress.value = {
      done: uploadProgress.value.done + 1,
      total: files.length,
    };
  }

  uploading.value = false;
  uploadProgress.value = { done: 0, total: 0 };
}

function onTileClick(i: number) {
  if (touch) tileSheet.value = i;
  else previewIndex.value = i;
}

function moveImage(i: number, dir: -1 | 1) {
  const j = i + dir;
  if (j < 0 || j >= images.value.length) return;
  const arr = images.value;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  if (tileSheet.value === i) tileSheet.value = j;
  else if (tileSheet.value === j) tileSheet.value = i;
}

function removeImage(i: number) {
  images.value.splice(i, 1);
  tileSheet.value = null;
}

function setCover(i: number) {
  const [url] = images.value.splice(i, 1);
  images.value.unshift(url);
  tileSheet.value = null;
}

function onDropImage(i: number) {
  const from = dragIndex.value;
  dragIndex.value = null;
  if (from === null || from === i) return;
  const arr = images.value;
  const [moved] = arr.splice(from, 1);
  arr.splice(i, 0, moved);
}

function stepPreview(dir: number) {
  if (previewIndex.value === null) return;
  const n = images.value.length;
  previewIndex.value = (previewIndex.value + dir + n) % n;
}

/* ---------------- 路线预览 ---------------- */
const preview = ref<RouteResult | null>(null);
const previewLoading = ref(false);
let previewTimer: number | undefined;

const routeStops = computed<Stop[]>(() =>
  stops.value.map((s) => ({ name: s.name, lng: s.lng, lat: s.lat, note: s.note })),
);

async function refreshPreview() {
  if (stops.value.length < 2) {
    preview.value = null;
    return;
  }
  previewLoading.value = true;
  try {
    preview.value = await api.route({
      mode: form.mode,
      modes: legModes.value,
      stops: routeStops.value,
      city: form.city,
    });
  } catch {
    preview.value = null;
  } finally {
    previewLoading.value = false;
  }
}

watch(
  [
    () => legModes.value.join(','),
    () => stops.value.map((s) => s.key).join(','),
  ],
  () => {
    window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(refreshPreview, 320);
  },
);

/* ---------------- 标签 ---------------- */
function toggleTag(tag: string) {
  const i = form.tags.indexOf(tag);
  if (i >= 0) form.tags.splice(i, 1);
  else if (form.tags.length < 6) form.tags.push(tag);
}

function addCustomTag() {
  const t = customTag.value.trim().replace(/^#/, '');
  if (t && !form.tags.includes(t) && form.tags.length < 6) form.tags.push(t);
  customTag.value = '';
}

/* ---------------- 提交 ---------------- */
async function submit() {
  errors.value = [];
  if (form.title.trim().length < 4) errors.value.push('标题至少 4 个字');
  if (form.content.trim().length < 20) errors.value.push('正文至少 20 个字，把走过的路写清楚一点');
  if (stops.value.length < 2) errors.value.push('路线至少要有 2 个地点，地图和通行时间都依赖它');
  if (errors.value.length) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  submitting.value = true;
  try {
    const guide = await api.createGuide({
      title: form.title.trim(),
      content: form.content.trim(),
      city: form.city.trim() || stops.value[0]?.city || '未标注',
      cover: coverUrl.value || null,
      images: images.value,
      scene: form.scene,
      tags: form.tags,
      budget: form.budget,
      bestSeason: form.bestSeason,
      duration: form.duration,
      route: { mode: legModes.value[0] || form.mode, modes: legModes.value, stops: routeStops.value },
    });
    router.push(`/guide/${guide.id}`);
  } catch (err) {
    errors.value = [(err as Error).message];
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } finally {
    submitting.value = false;
  }
}

onBeforeUnmount(() => {
  window.clearTimeout(searchTimer);
  window.clearTimeout(previewTimer);
});
</script>

<template>
  <div class="page publish">
    <div class="container">
      <header class="ph">
        <h1>发布一篇攻略</h1>
        <p>把你走过的路写下来：路线、通行方式、花了多久，别人照着就能走。</p>
      </header>

      <div v-if="errors.length" class="errors">
        <AppIcon name="close" :size="15" />
        <div>
          <p v-for="e in errors" :key="e">{{ e }}</p>
        </div>
      </div>

      <div class="grid">
        <div class="form-col">
          <!-- 图片 -->
          <section class="block img-block">
            <div class="block-head">
              <h2>
                图片
                <span class="img-count">{{ images.length }}/{{ MAX_IMAGES }}</span>
              </h2>
              <span class="hint">第一张自动作为封面</span>
            </div>

            <div class="img-grid">
              <button
                v-for="(src, i) in images"
                :key="`${src}-${i}`"
                class="img-tile"
                type="button"
                draggable="true"
                @dragstart="dragIndex = i"
                @dragover.prevent
                @drop.prevent="onDropImage(i)"
                @click="onTileClick(i)"
              >
                <img :src="src" alt="" draggable="false" />
                <span v-if="i === 0" class="cover-flag">封面</span>
                <span class="img-index">{{ i + 1 }}</span>
                <span class="tile-del" role="button" aria-label="删除这张" @click.stop="removeImage(i)">
                  <AppIcon name="close" :size="12" />
                </span>
                <span
                  v-if="i !== 0"
                  class="tile-cover-btn"
                  role="button"
                  title="设为封面"
                  @click.stop="setCover(i)"
                >
                  设为封面
                </span>
              </button>

              <button
                v-if="remaining > 0"
                class="img-add"
                :class="{ busy: uploading }"
                type="button"
                @click="openAddSheet"
              >
                <template v-if="uploading">
                  <span class="spinner" />
                  <strong>{{ uploadProgress.done }}/{{ uploadProgress.total }}</strong>
                  <small>上传中</small>
                </template>
                <template v-else>
                  <AppIcon name="plus" :size="22" />
                  <strong>添加图片</strong>
                  <small>{{ images.length }}/{{ MAX_IMAGES }}</small>
                </template>
              </button>
            </div>

            <p class="img-tip">
              {{
                touch
                  ? '点图片可预览、设为封面、调整顺序或删除'
                  : '拖动可排序，点击可预览；第一张就是封面'
              }}
            </p>

            <div v-if="!images.length" class="scene-picker">
              <span class="lbl">没有图片时使用自动生成的插画封面</span>
              <button
                v-for="s in SCENES"
                :key="s.key"
                class="chip"
                :class="{ active: form.scene === s.key }"
                type="button"
                @click="form.scene = s.key"
              >
                {{ s.label }}
              </button>
            </div>
          </section>

          <!-- 标题正文 -->
          <section class="block">
            <div class="block-head">
              <h2>标题与正文</h2>
              <span class="hint">{{ form.title.length }}/60</span>
            </div>
            <input
              v-model="form.title"
              class="input title-input"
              maxlength="60"
              placeholder="标题要有信息量，比如「大理洱海骑行 2 天：电动车 + 生态廊道」"
            />
            <textarea
              v-model="form.content"
              class="input textarea"
              rows="10"
              placeholder="正文可以这样写：&#10;## 路线怎么走&#10;古城取车 → 才村码头 → 喜洲 → 双廊&#10;&#10;## 花多少钱&#10;- 电动车 60 元/天&#10;- 住宿 300 起"
            />
            <p class="format-tip">
              支持 <code>## 小标题</code>、<code>- 列表</code>、<code>**加粗**</code>
            </p>
          </section>

          <!-- 基本信息 -->
          <section class="block">
            <div class="block-head">
              <h2>基本信息</h2>
            </div>
            <div class="field-grid">
              <label class="field">
                <span>城市</span>
                <input v-model="form.city" class="input" placeholder="如：大理" />
              </label>
              <label class="field">
                <span>行程天数</span>
                <input v-model="form.duration" class="input" placeholder="如：2 天 1 夜" />
              </label>
              <label class="field">
                <span>人均花费</span>
                <input v-model="form.budget" class="input" placeholder="如：人均 450 元" />
              </label>
              <label class="field">
                <span>最佳季节</span>
                <input v-model="form.bestSeason" class="input" placeholder="如：3-5 月" />
              </label>
            </div>
          </section>

          <!-- 路线 -->
          <section class="block">
            <div class="block-head">
              <h2>路线地点</h2>
              <span class="hint">按顺序添加，再给每一段选交通工具</span>
            </div>

            <div class="place-search">
              <AppIcon name="search" :size="16" />
              <input
                v-model="placeKeyword"
                class="place-input"
                placeholder="搜索地点，如「喜洲古镇」"
              />
              <span v-if="searching" class="tiny muted">搜索中…</span>
            </div>

            <div v-if="placeResults.length" class="place-results">
              <button
                v-for="p in placeResults"
                :key="`${p.name}-${p.lng}`"
                class="place-item"
                type="button"
                @click="addPlace(p)"
              >
                <AppIcon name="pin" :size="14" />
                <span class="pname">{{ p.name }}</span>
                <span class="pmeta">{{ p.city }} {{ p.address }}</span>
                <AppIcon name="plus" :size="14" />
              </button>
            </div>

            <div v-if="stops.length" class="stop-list">
              <div v-for="(s, i) in stops" :key="s.key" class="stop-row">
                <span class="idx" :class="{ first: i === 0, last: i === stops.length - 1 }">
                  {{ i === 0 ? '起' : i === stops.length - 1 ? '终' : i }}
                </span>
                <div class="stop-fields">
                  <strong>{{ s.name }}</strong>
                  <input v-model="s.note" class="note-input" placeholder="在这里做什么（可选）" />
                </div>
                <div class="stop-btns">
                  <button type="button" :disabled="i === 0" title="上移" @click="moveStop(i, -1)">
                    <AppIcon name="up" :size="13" />
                  </button>
                  <button
                    type="button"
                    :disabled="i === stops.length - 1"
                    title="下移"
                    @click="moveStop(i, 1)"
                  >
                    <AppIcon name="down" :size="13" />
                  </button>
                  <button type="button" class="danger" title="删除" @click="removeStop(i)">
                    <AppIcon name="trash" :size="13" />
                  </button>
                </div>
              </div>
            </div>
            <p v-else class="empty-tip">还没有地点。至少添加 2 个，路线卡片才会出现在攻略里。</p>

            <!-- 每一段单独选交通工具 -->
            <div v-if="stops.length >= 2" class="leg-editor">
              <div class="leg-editor-head">
                <strong>每一段怎么走</strong>
                <div class="quick">
                  <span>全部设为</span>
                  <button
                    v-for="m in MODE_ORDER"
                    :key="m"
                    class="mini-mode"
                    type="button"
                    @click="setAllModes(m)"
                  >
                    {{ MODE_META[m].short }}
                  </button>
                </div>
              </div>

              <div v-for="(m, i) in legModes" :key="`leg-${i}`" class="leg-row">
                <span class="leg-path">
                  {{ stops[i]?.name }}
                  <AppIcon name="arrow" :size="11" />
                  {{ stops[i + 1]?.name }}
                </span>
                <div class="leg-opts">
                  <button
                    v-for="mm in MODE_ORDER"
                    :key="mm"
                    class="leg-opt"
                    :class="{ on: m === mm }"
                    :style="m === mm ? { borderColor: MODE_META[mm].color, color: MODE_META[mm].color, background: `${MODE_META[mm].color}12` } : {}"
                    type="button"
                    @click="legModes[i] = mm"
                  >
                    <ModeIcon :name="MODE_META[mm].icon" :size="12" />
                    {{ MODE_META[mm].label }}
                  </button>
                </div>
              </div>
            </div>

            <div v-if="preview && stops.length >= 2" class="preview-meta">
              <span>
                <ModeIcon :name="preview.mixed ? 'mixed' : MODE_META[form.mode].icon" :size="14" />
                {{ preview.modeLabel }}
              </span>
              <span>全程 {{ formatDistance(preview.distance) }}</span>
              <span>约 {{ formatDuration(preview.duration) }}</span>
              <span class="src">{{ preview.source === 'amap' ? '高德实时' : '模拟路线' }}</span>
            </div>
          </section>

          <!-- 标签 -->
          <section class="block">
            <div class="block-head">
              <h2>标签</h2>
              <span class="hint">{{ form.tags.length }}/6</span>
            </div>
            <div class="tag-picker">
              <button
                v-for="t in PRESET_TAGS"
                :key="t"
                class="chip"
                :class="{ active: form.tags.includes(t) }"
                type="button"
                @click="toggleTag(t)"
              >
                # {{ t }}
              </button>
              <span
                v-for="t in form.tags.filter((x) => !PRESET_TAGS.includes(x))"
                :key="t"
                class="chip active"
              >
                # {{ t }}
              </span>
            </div>
            <div class="custom-tag">
              <input
                v-model="customTag"
                class="input"
                placeholder="自定义标签，回车添加"
                @keydown.enter.prevent="addCustomTag"
              />
              <button class="btn btn-ghost btn-sm" type="button" @click="addCustomTag">添加</button>
            </div>
          </section>

          <div class="submit-bar">
            <button class="btn btn-primary btn-lg" type="button" :disabled="submitting" @click="submit">
              {{ submitting ? '发布中…' : '发布攻略' }}
            </button>
            <span class="tiny muted">发布后会直接出现在首页</span>
          </div>
        </div>

        <!-- 侧边预览 -->
        <aside class="side">
          <div class="sticky">
            <p class="side-label">实时预览</p>
            <div class="preview-card">
              <div class="pc-cover">
                <img v-if="coverUrl" :src="coverUrl" alt="" />
                <CoverArt v-else seed="draft-preview" :scene="form.scene" :ratio="0.78" :label="form.city" />
              </div>
              <div class="pc-body">
                <p class="pc-title">{{ form.title || '你的攻略标题会出现在这里' }}</p>
                <div class="pc-tags">
                  <span v-for="t in form.tags.slice(0, 3)" :key="t" class="tag">{{ t }}</span>
                  <span v-if="form.city" class="tag city">{{ form.city }}</span>
                </div>
                <div class="pc-foot">
                  <span class="avatar">我</span>
                  <span>{{ form.duration || '天数待填' }}</span>
                </div>
              </div>
            </div>

            <div v-if="stops.length >= 2" class="preview-map">
              <RouteMap
                :route="preview"
                :stops="routeStops"
                :mode="form.mode"
                :height="240"
                :loading="previewLoading"
              />
            </div>
            <p v-else class="side-tip">添加 2 个以上地点后，这里会显示路线预览。</p>
          </div>
        </aside>
      </div>

      <!-- 隐藏的文件选择器：相册可多选，拍照调用后置摄像头 -->
      <input ref="albumInput" type="file" accept="image/*" multiple hidden @change="onPickFiles" />
      <input
        ref="cameraInput"
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        @change="onPickFiles"
      />

      <!-- 移动端：添加图片方式 -->
      <Transition name="sheet">
        <div v-if="addSheet" class="mask" @click.self="addSheet = false">
          <div class="sheet">
            <p class="sheet-title">添加图片</p>
            <p class="sheet-sub">还能添加 {{ remaining }} 张，单张不超过 8MB</p>
            <button class="sheet-item" type="button" @click="pickFromCamera">
              <AppIcon name="camera" :size="18" />
              拍照
            </button>
            <button class="sheet-item" type="button" @click="pickFromAlbum">
              <AppIcon name="image" :size="18" />
              从相册选择（可多选）
            </button>
            <button class="sheet-cancel" type="button" @click="addSheet = false">取消</button>
          </div>
        </div>
      </Transition>

      <!-- 移动端：单张图片操作 -->
      <Transition name="sheet">
        <div v-if="tileSheet !== null" class="mask" @click.self="tileSheet = null">
          <div class="sheet">
            <p class="sheet-title">第 {{ (tileSheet ?? 0) + 1 }} 张图片</p>
            <button class="sheet-item" type="button" @click="previewIndex = tileSheet; tileSheet = null">
              <AppIcon name="search" :size="18" />
              查看大图
            </button>
            <button v-if="tileSheet > 0" class="sheet-item" type="button" @click="setCover(tileSheet)">
              <AppIcon name="image" :size="18" />
              设为封面
            </button>
            <button v-if="tileSheet > 0" class="sheet-item" type="button" @click="moveImage(tileSheet, -1)">
              <AppIcon name="up" :size="18" />
              前移一位
            </button>
            <button
              v-if="tileSheet < images.length - 1"
              class="sheet-item"
              type="button"
              @click="moveImage(tileSheet, 1)"
            >
              <AppIcon name="down" :size="18" />
              后移一位
            </button>
            <button class="sheet-item danger" type="button" @click="removeImage(tileSheet)">
              <AppIcon name="trash" :size="18" />
              删除这张
            </button>
            <button class="sheet-cancel" type="button" @click="tileSheet = null">取消</button>
          </div>
        </div>
      </Transition>

      <!-- 全屏预览 -->
      <div v-if="previewIndex !== null" class="preview-mask" @click.self="previewIndex = null">
        <img :src="images[previewIndex]" alt="" />
        <button class="pv-close" type="button" aria-label="关闭" @click="previewIndex = null">
          <AppIcon name="close" :size="18" />
        </button>
        <template v-if="images.length > 1">
          <button class="pv-nav prev" type="button" aria-label="上一张" @click="stepPreview(-1)">
            <AppIcon name="back" :size="18" />
          </button>
          <button class="pv-nav next" type="button" aria-label="下一张" @click="stepPreview(1)">
            <AppIcon name="arrow" :size="18" />
          </button>
          <span class="pv-count">{{ previewIndex + 1 }} / {{ images.length }}</span>
        </template>
      </div>

      <!-- 移动端底部发布条 -->
      <div class="mobile-bar">
        <span class="mb-info">
          {{ images.length }}/{{ MAX_IMAGES }} 张图 · {{ form.title ? '标题已填' : '还没写标题' }}
        </span>
        <button class="btn btn-primary" type="button" :disabled="submitting" @click="submit">
          {{ submitting ? '发布中…' : '发布' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ph {
  padding: 34px 0 20px;
}

.ph h1 {
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.ph p {
  margin-top: 8px;
  font-size: 14px;
  color: var(--ink-3);
}

.errors {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin-bottom: 16px;
  padding: 12px 14px;
  border-radius: 12px;
  background: #fff4f5;
  border: 1px solid #ffd6dd;
  color: #c0264a;
  font-size: 13px;
}

.grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 28px;
  padding-bottom: 60px;
}

.block {
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 20px;
  margin-bottom: 16px;
}

.block-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.block-head h2 {
  font-size: 15.5px;
  font-weight: 700;
}

.hint {
  font-size: 12px;
  color: var(--muted);
  text-align: right;
}

/* ---------------- 多图上传 ---------------- */
.img-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.img-count {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
}

.img-tile {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  aspect-ratio: 3 / 4;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--bg-3);
  cursor: grab;
  -webkit-tap-highlight-color: transparent;
}

.img-tile:active {
  cursor: grabbing;
}

.img-tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  pointer-events: none;
}

.cover-flag {
  position: absolute;
  left: 6px;
  top: 6px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--brand);
  color: #fff;
  font-size: 10.5px;
  font-weight: 600;
}

.img-index {
  position: absolute;
  left: 6px;
  bottom: 6px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(15, 15, 20, 0.5);
  color: #fff;
  font-size: 10.5px;
  display: grid;
  place-items: center;
}

/* 删除按钮：手机上也要一直看得到 */
.tile-del {
  position: absolute;
  right: 5px;
  top: 5px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(15, 15, 20, 0.55);
  color: #fff;
  cursor: pointer;
}

.tile-del:hover {
  background: var(--brand);
}

/* 桌面端：悬停可直接设为封面（手机端走底部操作面板） */
.tile-cover-btn {
  display: none;
  position: absolute;
  right: 5px;
  bottom: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  color: var(--ink-2);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
}

@media (hover: hover) and (pointer: fine) {
  .tile-cover-btn {
    display: block;
  }
}

.tile-cover-btn:hover {
  background: #fff;
  color: var(--brand);
}

.img-add {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  aspect-ratio: 3 / 4;
  border-radius: 12px;
  border: 1.5px dashed var(--line-2);
  background: var(--bg-2);
  color: var(--ink-3);
  cursor: pointer;
  transition: all 0.15s ease;
}

.img-add:hover {
  border-color: var(--brand);
  color: var(--brand);
  background: #fffafb;
}

.img-add.busy {
  opacity: 0.7;
  pointer-events: none;
}

.img-add strong {
  font-size: 12px;
}

.img-add small {
  font-size: 11px;
  color: var(--muted);
}

.img-tip {
  margin-top: 10px;
  font-size: 12px;
  color: var(--muted);
}

/* 手机上用 App 那样的方形小格子，而不是表单样式的竖图 + 虚线框 */
@media (max-width: 640px) {
  .img-block {
    padding: 14px 14px 16px;
  }

  .img-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .img-tile,
  .img-add {
    aspect-ratio: 1 / 1;
    border-radius: 9px;
  }

  .img-add {
    border: none;
    background: #f4f4f7;
    gap: 2px;
  }

  .img-add:active {
    background: #ebebf0;
  }

  .img-add strong {
    display: none;
  }

  .img-add small {
    font-size: 10.5px;
  }

  .img-tip {
    display: none;
  }

  .cover-flag {
    left: 5px;
    top: 5px;
    padding: 0 6px;
    font-size: 10px;
  }

  .img-index {
    left: 5px;
    bottom: 5px;
    min-width: 16px;
    height: 16px;
    font-size: 10px;
  }

  .tile-del {
    right: 3px;
    top: 3px;
    width: 26px;
    height: 26px;
  }
}

.scene-picker {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 14px;
}

.lbl {
  font-size: 12.5px;
  color: var(--muted);
}

.input {
  width: 100%;
  padding: 10px 13px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: #fff;
  outline: none;
  font-size: 14px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.input:focus {
  border-color: #ffb7c4;
  box-shadow: 0 0 0 3px rgba(255, 43, 78, 0.08);
}

.title-input {
  font-size: 16px;
  font-weight: 600;
  padding: 12px 14px;
  margin-bottom: 10px;
}

.textarea {
  resize: vertical;
  line-height: 1.8;
  min-height: 200px;
  font-size: 14px;
}

.format-tip {
  margin-top: 8px;
  font-size: 12px;
  color: var(--muted);
}

.format-tip code {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-3);
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field > span {
  font-size: 12.5px;
  color: var(--ink-3);
}

.leg-editor {
  margin-top: 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 12px 13px;
  background: var(--bg-2);
}

.leg-editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.leg-editor-head strong {
  font-size: 13px;
  font-weight: 700;
}

.quick {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--muted);
}

.mini-mode {
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: #fff;
  font-size: 11.5px;
  color: var(--ink-3);
  transition: all 0.15s ease;
}

.mini-mode:hover {
  border-color: var(--brand);
  color: var(--brand);
}

.leg-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 7px 0;
  border-top: 1px dashed var(--line-2);
}

.leg-row:first-of-type {
  border-top: none;
}

.leg-path {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 1;
  min-width: 150px;
  font-size: 12.5px;
  color: var(--ink-2);
}

.leg-path :deep(svg) {
  color: var(--muted);
}

.leg-opts {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}

.leg-opt {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: #fff;
  color: var(--ink-3);
  font-size: 11.5px;
  transition: all 0.15s ease;
}

.leg-opt:hover {
  border-color: var(--line-2);
  color: var(--ink);
}

.leg-opt.on {
  font-weight: 600;
}

.place-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 13px;
  height: 42px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: #fff;
  color: var(--muted);
}

.place-search:focus-within {
  border-color: #ffb7c4;
}

.place-input {
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  font-size: 14px;
}

.place-results {
  margin-top: 8px;
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: var(--shadow-2);
}

.place-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 10px 13px;
  background: #fff;
  color: var(--ink-2);
  font-size: 13.5px;
  text-align: left;
  border-bottom: 1px solid var(--line);
}

.place-item:last-child {
  border-bottom: none;
}

.place-item:hover {
  background: var(--bg-2);
  color: var(--brand);
}

.pname {
  font-weight: 600;
}

.pmeta {
  flex: 1;
  font-size: 11.5px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stop-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}

.stop-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: var(--bg-2);
}

.idx {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #fff;
  border: 1px solid var(--line-2);
  color: var(--ink-2);
  font-size: 11px;
  font-weight: 700;
  display: grid;
  place-items: center;
  flex: none;
}

.idx.first {
  background: #16a34a;
  border-color: #16a34a;
  color: #fff;
}

.idx.last {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
}

.stop-fields {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.stop-fields strong {
  font-size: 13.5px;
  font-weight: 600;
}

.note-input {
  border: none;
  background: transparent;
  outline: none;
  font-size: 12.5px;
  color: var(--ink-3);
  padding: 0;
}

.note-input::placeholder {
  color: var(--muted);
}

.stop-btns {
  display: flex;
  gap: 2px;
  flex: none;
}

.stop-btns button {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
}

.stop-btns button:hover:not(:disabled) {
  background: #fff;
  color: var(--ink);
}

.stop-btns button.danger:hover {
  color: var(--brand);
}

.stop-btns button:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.empty-tip {
  margin-top: 10px;
  padding: 14px;
  border-radius: 10px;
  background: var(--bg-2);
  font-size: 12.5px;
  color: var(--muted);
  text-align: center;
}

.preview-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
  padding: 10px 13px;
  border-radius: 10px;
  background: #f3fbf7;
  border: 1px solid #d8f0e3;
  font-size: 12.5px;
  color: #0f7a45;
  font-weight: 500;
}

.preview-meta span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.preview-meta .src {
  margin-left: auto;
  color: #7a9a89;
  font-weight: 400;
}

.tag-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.custom-tag {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.submit-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 0 20px;
}

/* ---------------- 侧边 ---------------- */
.side {
  position: relative;
}

.sticky {
  position: sticky;
  top: calc(var(--header-h) + 20px);
}

.side-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  letter-spacing: 0.04em;
  margin-bottom: 10px;
}

.preview-card {
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: #fff;
  box-shadow: var(--shadow-1);
}

.pc-cover img {
  width: 100%;
  aspect-ratio: 3 / 4;
  object-fit: cover;
}

.pc-body {
  padding: 10px 12px 12px;
}

.pc-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.pc-title:empty::before {
  content: '你的攻略标题会出现在这里';
  color: var(--muted);
}

.pc-tags {
  display: flex;
  gap: 5px;
  margin-top: 8px;
  overflow: hidden;
}

.pc-tags .tag.city {
  color: var(--brand);
  background: var(--brand-soft);
}

.pc-foot {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 11.5px;
  color: var(--muted);
}

.pc-foot .avatar {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--brand);
  color: #fff;
  font-size: 10px;
  display: grid;
  place-items: center;
}

.preview-map {
  margin-top: 14px;
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid var(--line);
  box-shadow: var(--shadow-1);
}

.side-tip {
  margin-top: 14px;
  padding: 12px;
  border-radius: 10px;
  background: var(--bg-2);
  font-size: 12px;
  color: var(--muted);
  line-height: 1.6;
}

@media (max-width: 960px) {
  .grid {
    grid-template-columns: 1fr;
  }

  .side {
    display: none;
  }

  .field-grid {
    grid-template-columns: 1fr;
  }
}

/* 手机：分区式表单，像 App 的发布流程 */
@media (max-width: 640px) {
  .ph {
    padding: 14px 2px 6px;
  }

  .ph h1 {
    font-size: 21px;
  }

  .ph p {
    margin-top: 6px;
    font-size: 13px;
  }

  .errors {
    margin: 0 2px 10px;
  }

  .grid {
    gap: 0;
    padding-bottom: 12px;
  }

  .block {
    border: none;
    border-radius: 0;
    box-shadow: none;
    padding: 16px 2px 18px;
    margin: 0;
    border-bottom: 8px solid var(--bg-3);
  }

  .scene-picker {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .scene-picker .lbl {
    flex-basis: 100%;
  }

  .scene-picker .chip {
    height: 30px;
    font-size: 12.5px;
  }

  .block-head {
    margin-bottom: 12px;
  }

  .block-head h2 {
    font-size: 15px;
  }

  .hint {
    font-size: 11.5px;
  }

  .submit-bar {
    display: none;
  }

  .tag-picker .chip {
    height: 30px;
    font-size: 12.5px;
  }
}

/* ---------------- 移动端：底部动作面板 / 预览 / 发布条 ---------------- */
.mask {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(15, 15, 20, 0.42);
  backdrop-filter: blur(2px);
}

.sheet {
  width: 100%;
  max-width: 560px;
  padding: 8px 12px calc(12px + env(safe-area-inset-bottom));
  border-radius: 18px 18px 0 0;
  background: #fff;
  box-shadow: 0 -8px 32px rgba(20, 20, 30, 0.18);
}

.sheet-title {
  padding: 10px 6px 2px;
  font-size: 14px;
  font-weight: 700;
  text-align: center;
}

.sheet-sub {
  padding-bottom: 10px;
  font-size: 11.5px;
  color: var(--muted);
  text-align: center;
}

.sheet-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 52px;
  padding: 0 8px;
  border-radius: 10px;
  font-size: 15px;
  color: var(--ink);
  text-align: left;
}

.sheet-item:active {
  background: var(--bg-3);
}

.sheet-item.danger {
  color: var(--brand);
}

.sheet-cancel {
  width: 100%;
  height: 50px;
  margin-top: 6px;
  border-radius: 10px;
  border-top: 1px solid var(--line);
  font-size: 15px;
  color: var(--ink-3);
}

.sheet-enter-active,
.sheet-leave-active {
  transition: opacity 0.18s ease;
}

.sheet-enter-active .sheet,
.sheet-leave-active .sheet {
  transition: transform 0.22s cubic-bezier(0.22, 0.61, 0.36, 1);
}

.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}

.sheet-enter-from .sheet,
.sheet-leave-to .sheet {
  transform: translateY(100%);
}

.preview-mask {
  position: fixed;
  inset: 0;
  z-index: 130;
  display: grid;
  place-items: center;
  background: rgba(8, 8, 10, 0.96);
}

.preview-mask img {
  max-width: 96vw;
  max-height: 86vh;
  object-fit: contain;
  border-radius: 8px;
}

.pv-close {
  position: absolute;
  top: calc(12px + env(safe-area-inset-top));
  right: 12px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
}

.pv-nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
}

.pv-nav.prev {
  left: 10px;
}

.pv-nav.next {
  right: 10px;
}

.pv-count {
  position: absolute;
  bottom: calc(18px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  padding: 3px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
  font-size: 12px;
}

.spinner {
  width: 18px;
  height: 18px;
  border: 2px solid var(--line-2);
  border-top-color: var(--brand);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* 底部固定发布条：只在手机尺寸出现 */
.mobile-bar {
  display: none;
}

@media (max-width: 640px) {
  .publish {
    padding-bottom: calc(76px + env(safe-area-inset-bottom));
  }

  .submit-bar {
    display: none;
  }

  .mobile-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 80;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
    background: rgba(255, 255, 255, 0.94);
    border-top: 1px solid var(--line);
    backdrop-filter: saturate(180%) blur(12px);
  }

  .mb-info {
    flex: 1;
    font-size: 12px;
    color: var(--muted);
  }

  .mobile-bar .btn {
    min-width: 108px;
    height: 42px;
    font-size: 15px;
  }
}
</style>
