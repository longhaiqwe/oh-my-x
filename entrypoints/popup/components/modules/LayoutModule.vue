<script setup lang="ts">
import { ref, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { getScrollContainer, useSettingsSurface } from '../../modules'
import SubPage from '../ui/SubPage.vue'
import RewindCard from '../sections/RewindCard.vue'
import RewindDetail from '../sections/RewindDetail.vue'
import ImmersiveTranslateCard from '../sections/ImmersiveTranslateCard.vue'
import ImmersiveTranslateDetail from '../sections/ImmersiveTranslateDetail.vue'
import VideoSubtitlesCard from '../sections/VideoSubtitlesCard.vue'
import VideoSubtitlesDetail from '../sections/VideoSubtitlesDetail.vue'

type LayoutSubPage = 'rewind' | 'translate' | 'subtitles' | null

const surface = useSettingsSurface()
function readSubPage(): LayoutSubPage {
  if (surface !== 'options') return null
  if (location.hash === '#layout/rewind') return 'rewind'
  if (location.hash === '#layout/translate') return 'translate'
  if (location.hash === '#layout/subtitles') return 'subtitles'
  return null
}

const activeSubPage = ref<LayoutSubPage>(readSubPage())
let overviewScroll = 0
const syncHash = () => {
  if (surface === 'options') activeSubPage.value = readSubPage()
}
onMounted(() => window.addEventListener('hashchange', syncHash))
onBeforeUnmount(() => window.removeEventListener('hashchange', syncHash))

async function openSubPage(page: Exclude<LayoutSubPage, null>) {
  overviewScroll = getScrollContainer()?.scrollTop ?? 0
  activeSubPage.value = page
  if (surface === 'options') history.replaceState(null, '', `#layout/${page}`)
  await nextTick()
  const el = getScrollContainer()
  if (el) el.scrollTop = 0
}

const DETAIL_TRIGGER_IDS: Record<Exclude<LayoutSubPage, null>, string> = {
  rewind: 'rewind',
  translate: 'immersiveTranslate',
  subtitles: 'videoSubtitles',
}

async function back() {
  const closed = activeSubPage.value
  activeSubPage.value = null
  if (surface === 'options') history.replaceState(null, '', '#layout')
  await nextTick()
  const el = getScrollContainer()
  if (el) el.scrollTop = overviewScroll
  if (closed) {
    document
      .querySelector<HTMLElement>(`[data-details-for="${DETAIL_TRIGGER_IDS[closed]}"]`)
      ?.focus({ preventScroll: true })
  }
}

import {
 KeyTweetButton, KeySidebarColumn, KeyArticleToc, KeyArticleTopStats, KeyTimelineWidth, KeyNavigationWidth,
 KeySearchDefaultLatest, KeySearchFilterBar, KeySearchAskGrok, KeySearchEnterGrok, KeySearchAiQuery,
} from '../../../../storage-keys'
import { useI18n } from '../../composables/useI18n'
import WidthSlider from '../controls/WidthSlider.vue'
import ModuleHeader from '../ui/ModuleHeader.vue'
import GroupLabel from '../ui/GroupLabel.vue'
import FeatureList from '../ui/FeatureList.vue'
import FeatureCard from '../ui/FeatureCard.vue'
import FeatureSwitch from '../ui/FeatureSwitch.vue'
import NavigationCard from '../sections/NavigationCard.vue'
import SubRow from '../ui/SubRow.vue'

const { t, featureText, moduleText } = useI18n()
</script>

<template>
 <SubPage v-if="activeSubPage === 'rewind'" :parent-title="moduleText('layout','title')" :title="t('feature.rewind.label')" @back="back"><RewindDetail /></SubPage>
 <SubPage v-else-if="activeSubPage === 'translate'" :parent-title="moduleText('layout','title')" :title="t('feature.immersiveTranslate.label')" @back="back"><ImmersiveTranslateDetail /></SubPage>
 <SubPage v-else-if="activeSubPage === 'subtitles'" :parent-title="moduleText('layout','title')" :title="t('feature.videoSubtitles.label')" @back="back"><VideoSubtitlesDetail /></SubPage>
 <section v-else class="flex flex-col gap-4">
  <ModuleHeader module-id="layout" />

  <GroupLabel>{{ t('layout.groupLayout') }}</GroupLabel>
  <FeatureList>
   <FeatureCard feature-id="timelineWidth" variant="row">
    <WidthSlider :storage-key="KeyTimelineWidth" :min="600" :max="800" :step="50" :label="featureText('timelineWidth', 'label') ?? ''" />
   </FeatureCard>
   <FeatureCard feature-id="navigationWidth" variant="row">
    <WidthSlider :storage-key="KeyNavigationWidth" :min="200" :max="275" :step="25" :label="featureText('navigationWidth', 'label') ?? ''" />
   </FeatureCard>
   <FeatureCard feature-id="sidebarColumn" variant="row">
    <template #control>
     <!-- X 默认显示的元素，开关写成「隐藏…」，打开 = 隐藏；该设置存的就是“是否隐藏”：'on' 为隐藏 -->
     <FeatureSwitch :storage-key="KeySidebarColumn" :label="featureText('sidebarColumn', 'label')" />
    </template>
   </FeatureCard>
   <FeatureCard feature-id="tweetButton" variant="row">
    <template #control>
     <!-- 该设置存的是“是否显示”：'off' 为隐藏，所以反向绑定 -->
     <FeatureSwitch :storage-key="KeyTweetButton" invert :label="featureText('tweetButton', 'label')" />
    </template>
   </FeatureCard>
  </FeatureList>

  <GroupLabel>{{ t('layout.groupNavigation') }}</GroupLabel>
  <NavigationCard />

  <GroupLabel>{{ t('layout.groupReading') }}</GroupLabel>
  <FeatureList>
   <FeatureCard feature-id="articleToc" variant="row">
    <template #control>
     <FeatureSwitch :storage-key="KeyArticleToc" :label="featureText('articleToc', 'label')" />
    </template>
   </FeatureCard>
   <FeatureCard feature-id="articleTopStats" variant="row">
    <template #control>
     <FeatureSwitch :storage-key="KeyArticleTopStats" :label="featureText('articleTopStats', 'label')" />
    </template>
   </FeatureCard>
  </FeatureList>

  <RewindCard @open="openSubPage('rewind')" />
  <ImmersiveTranslateCard @open="openSubPage('translate')" />
  <VideoSubtitlesCard @open="openSubPage('subtitles')" />

  <GroupLabel>{{ t('layout.groupSearch') }}</GroupLabel>
  <FeatureList>
   <FeatureCard feature-id="searchLatest" variant="row">
    <template #control>
     <FeatureSwitch :storage-key="KeySearchDefaultLatest" :label="featureText('searchLatest', 'label')" />
    </template>
   </FeatureCard>
   <FeatureCard feature-id="searchFilters" variant="row">
    <template #control>
     <FeatureSwitch :storage-key="KeySearchFilterBar" :label="featureText('searchFilters', 'label')" />
    </template>
   </FeatureCard>
   <FeatureCard feature-id="searchGrok" variant="row">
    <template #control>
     <FeatureSwitch :storage-key="KeySearchAskGrok" :label="featureText('searchGrok', 'label')" />
    </template>
    <SubRow feature-id="searchEnterGrok">
     <FeatureSwitch :storage-key="KeySearchEnterGrok" :label="featureText('searchEnterGrok', 'label')" />
    </SubRow>
   </FeatureCard>
   <FeatureCard feature-id="searchAiQuery" variant="row">
    <template #control>
     <FeatureSwitch :storage-key="KeySearchAiQuery" :label="featureText('searchAiQuery', 'label')" />
    </template>
   </FeatureCard>
  </FeatureList>

  <p class="text-xs text-center leading-5 text-secondary-text">
   {{ t('layout.displayHint') }}
   <a href="https://twitter.com/i/display" target="_blank" rel="noreferrer" class="text-accent-text hover:underline">
    {{ t('layout.openDisplay') }}
   </a>
  </p>
 </section>
</template>
