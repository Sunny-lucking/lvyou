import { createRouter, createWebHistory } from 'vue-router';
import { isLoggedIn } from '@/stores/auth';

type ScrollTarget = { top?: number; left?: number; el?: string; behavior?: ScrollBehavior };

let pendingScroll: ScrollTarget | null = null;

/** 取出本次导航要滚动到的位置；由 App.vue 在新页面挂载前执行 */
export function takePendingScroll(): ScrollTarget | null {
  const target = pendingScroll;
  pendingScroll = null;
  return target;
}

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(to, from, saved) {
    // 全局 html 开了 scroll-behavior: smooth，这里必须显式 instant，
    // 否则从列表下方点进详情页会先停在原位置再平滑滚回顶部。
    const target: ScrollTarget = saved
      ? { ...saved, behavior: 'instant' }
      : to.hash
        ? { el: to.hash, top: 90, behavior: 'instant' }
        : { top: 0, behavior: 'instant' };

    // 同一页面只改 query（如首页切换筛选）：没有页面过渡，直接滚到目标
    if (to.path === from.path) {
      if (saved) return { ...saved, behavior: 'instant' };
      if (to.hash) return { el: to.hash, top: 90, behavior: 'instant' };
      return { top: 0, behavior: 'instant' };
    }

    // 跨页面切换：旧页面要先播 out-in 淡出动画，
    // 此时直接滚动会把旧列表滚到顶部闪一下；先记下来，
    // 等旧页面离场、新页面插入前由 App.vue 执行（见 onPageBeforeEnter）。
    pendingScroll = target;
    return false;
  },
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    { path: '/attractions', name: 'attractions', component: () => import('@/views/AttractionsView.vue') },
    {
      path: '/attractions/:id',
      name: 'attraction-detail',
      component: () => import('@/views/AttractionDetailView.vue'),
    },
    { path: '/guide/:id', name: 'guide', component: () => import('@/views/GuideDetailView.vue') },
    {
      path: '/publish',
      name: 'publish',
      component: () => import('@/views/PublishView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/chat', name: 'chat', component: () => import('@/views/ChatView.vue') },
    { path: '/explore', name: 'explore', component: () => import('@/views/ExploreView.vue') },
    { path: '/app', name: 'app', component: () => import('@/views/AppDownloadView.vue') },
    {
      path: '/games/undercover',
      name: 'undercover',
      component: () => import('@/views/UndercoverView.vue'),
    },
    {
      path: '/news',
      name: 'news',
      component: () => import('@/views/NewsView.vue'),
    },
    {
      path: '/news/:id',
      name: 'news-detail',
      component: () => import('@/views/NewsView.vue'),
    },
    {
      path: '/me',
      name: 'me',
      component: () => import('@/views/MeView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },
    {
      path: '/admin',
      name: 'admin',
      component: () => import('@/views/AdminView.vue'),
      meta: { standalone: true },
    },
    { path: '/user/:id', name: 'user', component: () => import('@/views/UserProfileView.vue') },
    {
      path: '/messages',
      name: 'messages',
      component: () => import('@/views/MessagesView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/messages/:id',
      name: 'thread',
      component: () => import('@/views/MessageThreadView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue') },
  ],
});

router.beforeEach((to) => {
  if (to.meta.requiresAuth && !isLoggedIn()) {
    return { path: '/login', query: { redirect: to.fullPath } };
  }
  if (to.name === 'login' && isLoggedIn()) {
    return { path: typeof to.query.redirect === 'string' ? to.query.redirect : '/' };
  }
  return true;
});

export default router;
