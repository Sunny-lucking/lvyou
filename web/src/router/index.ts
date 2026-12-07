import { createRouter, createWebHistory } from 'vue-router';
import { isLoggedIn } from '@/stores/auth';

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(to, from, saved) {
    if (saved) return saved;
    if (to.hash) return { el: to.hash, top: 90 };
    return { top: 0 };
  },
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    { path: '/guide/:id', name: 'guide', component: () => import('@/views/GuideDetailView.vue') },
    {
      path: '/publish',
      name: 'publish',
      component: () => import('@/views/PublishView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/chat', name: 'chat', component: () => import('@/views/ChatView.vue') },
    {
      path: '/me',
      name: 'me',
      component: () => import('@/views/MeView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },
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
