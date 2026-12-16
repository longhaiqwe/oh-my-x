<script setup lang="ts">
import ModuleHeader from '../ui/ModuleHeader.vue'
import AiServiceCard from '../sections/AiServiceCard.vue'
import AsrServiceCard from '../sections/AsrServiceCard.vue'
</script>

<template>
 <section class="flex flex-col gap-4">
  <ModuleHeader module-id="settings" />
  <AiServiceCard />
  <AsrServiceCard />
 </section>
</template>
