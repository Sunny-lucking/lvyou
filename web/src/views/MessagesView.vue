<script setup lang="ts">
import { useRouter } from 'vue-router';
import { MessagesList } from '@peigexing/auth-kit/vue';

const router = useRouter();
</script>

<template>
  <MessagesList
    title="消息"
    subtitle="私信你的旅伴，约时间、问路线都行"
    :thread-href="(id: string) => `/messages/${id}`"
    home-href="/"
    home-text="去发现"
    @open="(id: string) => router.push(`/messages/${id}`)"
  />
</template>
