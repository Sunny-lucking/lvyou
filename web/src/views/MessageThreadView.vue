<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { MessageThread, type MessageUserCard } from '@peigexing/auth-kit/vue';
import { startCall } from '@/stores/call';

const route = useRoute();
const router = useRouter();
const conversationId = computed(() => String(route.params.id));

async function callOther(other: MessageUserCard, video: boolean) {
  await startCall(
    other.id,
    {
      id: other.id,
      name: other.name,
      avatarColor: other.avatarColor,
      avatar: other.avatar,
    },
    video,
  );
}
</script>

<template>
  <MessageThread
    :conversation-id="conversationId"
    app-name="培歌行"
    :user-href="(id: string) => `/user/${id}`"
    :on-call="callOther"
    @back="router.back()"
    @open-user="(id: string) => router.push(`/user/${id}`)"
  />
</template>
