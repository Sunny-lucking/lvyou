import type {
  AppConfig,
  AuthUser,
  Guide,
  GuideComment,
  GuideSummary,
  PlaceItem,
  RouteResult,
  TravelMode,
  Stop,
  UserCard,
  UserProfile,
  ConversationSummary,
  Message,
  ChatSummary,
  ChatRecord,
  ChatMessage,
  Footprint,
  ViewedGuide,
  Attraction,
  AttractionFacets,
  AttractionMark,
  AttractionRegions,
} from '@/types';

const BASE = import.meta.env.VITE_API_BASE || '';
const TOKEN_KEY = 'lvx_token';

export function getStoredToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string>),
  };
  if (init.body && !(init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  // 登录态统一走三站共享的 HttpOnly Cookie（同源请求自动携带），不再发 Bearer
  const res = await fetch(`${BASE}${path}`, { ...init, headers, credentials: 'include' });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const err = new Error(data?.error || `请求失败（${res.status}）`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data as T;
}

function qs(params: Record<string, string | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const api = {
  config: () => request<AppConfig>('/api/config'),

  guides: (
    params: {
      q?: string;
      tag?: string;
      city?: string;
      author?: string;
      sort?: string;
      limit?: number;
      offset?: number;
    } = {},
  ) =>
    request<{
      total: number;
      items: GuideSummary[];
      hasMore: boolean;
      offset: number;
      limit: number;
    }>(`/api/guides${qs(params)}`),

  guide: (id: string) => request<Guide>(`/api/guides/${id}`),

  /** 推荐画像埋点：未登录时后端会忽略，不影响普通访问 */
  trackEvent: (type: string, value?: string, guideId?: string) =>
    request<{ ok: boolean }>('/api/recommend/event', {
      method: 'POST',
      body: JSON.stringify({ type, value, guideId }),
    }),

  /** 浏览记录（按攻略去重，最近浏览在前） */
  viewHistory: () =>
    request<{ items: ViewedGuide[] }>('/api/recommend/history'),

  clearViewHistory: () =>
    request<{ ok: boolean; removed: number }>('/api/recommend/history', {
      method: 'DELETE',
    }),

  createGuide: (payload: Record<string, unknown>) =>
    request<Guide>('/api/guides', { method: 'POST', body: JSON.stringify(payload) }),

  like: (id: string, liked: boolean) =>
    request<{ stats: { likes: number } }>(`/api/guides/${id}/like`, {
      method: 'POST',
      body: JSON.stringify({ liked }),
    }),

  removeGuide: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/guides/${id}`, { method: 'DELETE' }),

  favorite: (id: string, on: boolean) =>
    request<{ favorites: string[] }>(`/api/guides/${id}/favorite`, {
      method: 'POST',
      body: JSON.stringify({ on }),
    }),

  /* ---------------- 攻略评论 ---------------- */
  guideComments: (id: string) =>
    request<{ total: number; items: GuideComment[] }>(`/api/guides/${id}/comments`),

  addGuideComment: (
    id: string,
    payload: { text: string; images: string[]; parentId?: string; replyToId?: string },
  ) =>
    request<{ comment: GuideComment }>(`/api/guides/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteGuideComment: (commentId: string) =>
    request<{ ok: boolean; id: string; deletedReplies?: number }>(`/api/comments/${commentId}`, {
      method: 'DELETE',
    }),

  /* ---------------- 景点评论（与攻略评论同一套数据结构） ---------------- */
  attractionComments: (id: string) =>
    request<{ total: number; items: GuideComment[] }>(`/api/attractions/${id}/comments`),

  addAttractionComment: (
    id: string,
    payload: { text: string; images: string[]; parentId?: string; replyToId?: string },
  ) =>
    request<{ comment: GuideComment }>(`/api/attractions/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /* ---------------- 用户 / 关注 ---------------- */
  userProfile: (id: string) => request<{ user: UserProfile }>(`/api/users/${id}`),

  /** 我的足迹：按发布 / 收藏 / 浏览汇总去过的目的地 */
  footprint: () => request<Footprint>('/api/users/me/footprint'),

  /* ---------------- 国内景点 ---------------- */
  attractions: (
    params: {
      q?: string;
      province?: string;
      city?: string;
      category?: string;
      level?: string;
      sort?: string;
      bbox?: string;
      limit?: number;
      offset?: number;
    } = {},
  ) =>
    request<{ total: number; items: Attraction[]; hasMore: boolean }>(
      `/api/attractions${qs(params)}`,
    ),

  attractionFacets: () => request<AttractionFacets>('/api/attractions/facets'),

  /** 浏览器定位坐标 -> 当前省 / 市 */
  attractionLocate: (lng: number, lat: number) =>
    request<{ province: string; city: string }>(`/api/attractions/locate${qs({ lng, lat })}`),

  /** 景点地区树（省 → 地级市），按当前筛选统计；include=items 且总量 ≤ 300 时附带分组景点 */
  attractionRegions: (
    params: {
      q?: string;
      province?: string;
      city?: string;
      category?: string;
      level?: string;
      sort?: string;
      include?: string;
    } = {},
  ) => request<AttractionRegions>(`/api/attractions/regions${qs(params)}`),

  attractionDetail: (id: string) =>
    request<{
      attraction: Attraction;
      guides: GuideSummary[];
      mark: AttractionMark | null;
    }>(`/api/attractions/${id}`),

  attractionSearch: (q: string, city?: string) =>
    request<{ items: Attraction[]; online: boolean }>(
      `/api/attractions/search${qs({ q, city })}`,
    ),

  markAttraction: (id: string, status: 'want' | 'visited' | 'clear', note?: string) =>
    request<{ mark: AttractionMark | null }>(`/api/attractions/${id}/mark`, {
      method: 'POST',
      body: JSON.stringify({ status, note }),
    }),

  myAttractionMarks: () =>
    request<{ marks: (AttractionMark & { attraction_id: string })[] }>(
      '/api/attractions/marks/mine',
    ),

  followUser: (id: string, on: boolean) =>
    request<{ isFollowing: boolean; followers: number; following: number }>(
      `/api/users/${id}/follow`,
      { method: 'POST', body: JSON.stringify({ on }) },
    ),

  followers: (id: string) =>
    request<{ total: number; items: UserCard[] }>(`/api/users/${id}/followers`),

  following: (id: string) =>
    request<{ total: number; items: UserCard[] }>(`/api/users/${id}/following`),

  /* ---------------- 私信 ---------------- */
  conversations: () =>
    request<{ total: number; items: ConversationSummary[]; unreadTotal: number }>(
      '/api/conversations',
    ),

  startConversation: (userId: string) =>
    request<{ id: string }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),

  conversation: (id: string) =>
    request<{ conversation: { id: string; other: UserCard | null }; messages: Message[] }>(
      `/api/conversations/${id}`,
    ),

  sendMessage: (
    id: string,
    payload:
      | string
      | {
          text?: string;
          audio?: { url: string; duration: number };
          image?: { url: string; width?: number | null; height?: number | null };
          sticker?: string;
        },
  ) =>
    request<{ message: Message }>(`/api/conversations/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify(typeof payload === 'string' ? { text: payload } : payload),
    }),

  /** 发语音前先上传音频，返回 /uploads/xxx 地址 */
  uploadVoice: async (blob: Blob) => {
    const form = new FormData();
    form.append('file', blob, 'voice.webm');
    const res = await fetch(`${BASE}/api/upload/voice`, { method: 'POST', body: form });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || '语音上传失败');
    return data as { url: string; size: number };
  },

  unreadMessages: () => request<{ count: number }>('/api/messages/unread'),

  /* ---------------- AI 对话记录 ---------------- */
  aiConversations: () =>
    request<{ total: number; items: ChatSummary[] }>('/api/ai/conversations'),

  aiConversation: (id: string) =>
    request<{ conversation: ChatRecord }>(`/api/ai/conversations/${id}`),

  createAiConversation: (payload: { title?: string; messages?: ChatMessage[] } = {}) =>
    request<{ conversation: ChatRecord }>('/api/ai/conversations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAiConversation: (id: string, payload: { title?: string; messages?: ChatMessage[] }) =>
    request<{ conversation: ChatRecord }>(`/api/ai/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAiConversation: (id: string) =>
    request<{ ok: boolean }>(`/api/ai/conversations/${id}`, { method: 'DELETE' }),

  /* ---------------- 登录 ---------------- */
  authCode: (email: string) =>
    request<{ ok: boolean; email: string; ttl: number; devCode?: string; hint?: string }>(
      '/api/auth/code',
      { method: 'POST', body: JSON.stringify({ email }) },
    ),

  authLogin: (email: string, code: string) =>
    request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    }),

  authMe: () => request<{ user: AuthUser | null }>('/api/auth/me'),

  /** 手机号验证码登录（阿里云短信认证） */
  authPhoneCode: (phone: string) =>
    request<{ ok: boolean; phone: string; ttl: number; sent?: boolean; devCode?: string; hint?: string }>(
      '/api/auth/phone/code',
      { method: 'POST', body: JSON.stringify({ phone }) },
    ),
  authPhoneLogin: (phone: string, code: string) =>
    request<{ token: string; user: AuthUser }>('/api/auth/phone/login', {
      method: 'POST',
      body: JSON.stringify({ phone, code }),
    }),

  /** H5 一键登录（阿里云号码认证） */
  authOneClickToken: () =>
    request<{ accessToken: string; jwtToken: string }>('/api/auth/oneclick/token', { method: 'POST' }),
  authOneClickLogin: (spToken: string) =>
    request<{ token: string; user: AuthUser }>('/api/auth/oneclick/login', {
      method: 'POST',
      body: JSON.stringify({ spToken }),
    }),

  /** 绑定 / 更换邮箱 */
  authBindEmailCode: (email: string) =>
    request<{ ok: boolean; email: string; ttl: number; sent?: boolean; devCode?: string; hint?: string }>(
      '/api/auth/bind-email/code',
      { method: 'POST', body: JSON.stringify({ email }) },
    ),
  authBindEmail: (email: string, code: string) =>
    request<{ user: AuthUser; merged?: boolean }>('/api/auth/bind-email', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    }),

  authLogout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  updateProfile: (payload: { name?: string; bio?: string; avatar?: string | null }) =>
    request<{ user: AuthUser }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  tags: () =>
    request<{ tags: { name: string; count: number }[]; cities: { name: string; count: number }[] }>(
      '/api/tags',
    ),

  places: (keyword: string, city = '') =>
    request<{ items: PlaceItem[]; source: string }>(
      `/api/places${qs({ keyword, city })}`,
    ),

  route: (payload: {
    mode?: TravelMode;
    modes?: TravelMode[];
    stops: Stop[];
    city?: string;
  }) => request<RouteResult>('/api/route', { method: 'POST', body: JSON.stringify(payload) }),

  suggestions: () => request<{ items: string[]; mock: boolean }>('/api/ai/suggestions'),

  upload: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(`${BASE}/api/upload`, { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || '上传失败');
    return data as { url: string; size: number };
  },

  /** 一次传多张（最多 20 张），返回所有地址 */
  uploadMany: async (files: File[]) => {
    const form = new FormData();
    for (const f of files.slice(0, 20)) form.append('files', f);
    const res = await fetch(`${BASE}/api/upload`, { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || '上传失败');
    return data as { urls: string[]; size: number };
  },
};

export interface ChatHandlers {
  onMeta?: (payload: {
    mock?: boolean;
    model?: string;
    sources?: { id: string; title: string; city: string }[];
    fallback?: boolean;
    error?: string;
  }) => void;
  onSources?: (sources: { id: string; title: string; city: string }[]) => void;
  onThinking?: (chunk: string) => void;
  onDelta?: (chunk: string) => void;
  onDone?: () => void;
  onError?: (err: Error) => void;
}

/** 以 SSE 方式请求 AI 回答，逐字回调 */
export async function streamChat(
  messages: { role: 'user' | 'assistant'; content: string }[],
  handlers: ChatHandlers,
  signal?: AbortSignal,
) {
  try {
    const res = await fetch(`${BASE}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
      signal,
    });
    if (!res.ok || !res.body) throw new Error(`AI 请求失败（${res.status}）`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const lines = block.split('\n');
        let event = 'message';
        let data = '';
        for (const line of lines) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data += line.slice(5).trim();
        }
        if (!data) continue;
        let payload: any;
        try {
          payload = JSON.parse(data);
        } catch {
          continue;
        }
        if (event === 'meta') handlers.onMeta?.(payload);
        else if (event === 'sources') handlers.onSources?.(payload.sources || []);
        else if (event === 'thinking') handlers.onThinking?.(payload.delta || '');
        else if (event === 'delta') handlers.onDelta?.(payload.delta || '');
        else if (event === 'done') handlers.onDone?.();
      }
    }
    handlers.onDone?.();
  } catch (err) {
    if ((err as Error).name === 'AbortError') return;
    handlers.onError?.(err as Error);
  }
}
