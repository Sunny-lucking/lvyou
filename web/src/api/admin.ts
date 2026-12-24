/** 后台专用 API：管理员 token 与普通用户会话分开存放，互不干扰。 */
const TOKEN_KEY = 'lvx_admin_token';
const BASE = import.meta.env.VITE_API_BASE || '';

export function getAdminToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAdminToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

export interface AdminConfig {
  enabled: boolean;
  sessionHours: number;
}

export interface NamedCount {
  name: string;
  n: number;
}

export interface TrendPoint {
  day: string;
  label: string;
  guides: number;
  users: number;
  comments: number;
  messages: number;
}

export interface HotGuide {
  id: string;
  title: string;
  city: string;
  cover: string | null;
  views: number;
  likes: number;
  collects: number;
  createdAt: string;
}

export interface AdminOverview {
  counts: Record<string, number>;
  stats: { views: number; likes: number; collects: number };
  trends: TrendPoint[];
  hotGuides: HotGuide[];
  cities: NamedCount[];
  tags: NamedCount[];
  recent: {
    comments: { id: string; text: string; created_at: string; user_name: string | null; guide_title: string | null }[];
    users: { id: string; name: string; email: string | null; created_at: string }[];
    guides: { id: string; title: string; city: string; created_at: string }[];
  };
}

export interface AdminSystem {
  now: string;
  node: string;
  uptimeSeconds: number;
  mysql: { database: string; host: string; port: number };
  services: { amap: boolean; ai: boolean; aiModel: string; mail: boolean; signaling: boolean };
  tables: { name: string; rows: number; dataMb: number; indexMb: number }[];
}

export interface GuideRow {
  id: string;
  title: string;
  excerpt: string;
  city: string;
  scene: string;
  cover: string | null;
  authorId: string | null;
  stats: Record<string, number>;
  status: string;
  sourceUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserRow {
  id: string;
  name: string;
  email: string | null;
  avatarColor: string | null;
  avatar: string | null;
  bio: string;
  system: boolean;
  createdAt: string;
  guideCount: number;
  favoritesCount: number;
  followingCount: number;
  followersCount: number;
}

export interface CommentRow {
  id: string;
  guideId: string | null;
  attractionId?: string | null;
  guideTitle: string;
  userId: string;
  userName: string;
  text: string;
  images: string[];
  parentId: string | null;
  createdAt: string;
}

export interface ConversationRow {
  id: string;
  members: { id: string; name: string }[];
  createdAt: string;
  messageCount: number;
  lastText: string;
  lastAt: string | null;
  nameA: string;
  nameB: string;
}

export interface AiChatRow {
  id: string;
  userId: string;
  userName: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface Paged<T> {
  total: number;
  items: T[];
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const headers: Record<string, string> = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(init.headers as Record<string, string>),
  };
  if (init.body && !(init.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const err = new Error((data as { error?: string })?.error || `请求失败（${res.status}）`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = (data as { code?: string })?.code;
    throw err;
  }
  return data as T;
}

function qs(params: Record<string, string | number | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const adminApi = {
  config: () => request<AdminConfig>('/api/admin/config'),

  login: (password: string) =>
    request<{ token: string; expiresAt: number }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  overview: () => request<AdminOverview>('/api/admin/overview'),

  system: () => request<AdminSystem>('/api/admin/system'),

  guides: (params: { q?: string; city?: string; status?: string; sort?: string; limit?: number; offset?: number } = {}) =>
    request<Paged<GuideRow> & { cities: NamedCount[] }>(`/api/admin/guides${qs(params)}`),

  guide: (id: string) => request<{ guide: Record<string, unknown> }>(`/api/admin/guides/${encodeURIComponent(id)}`),

  users: (params: { q?: string; limit?: number; offset?: number } = {}) =>
    request<Paged<UserRow>>(`/api/admin/users${qs(params)}`),

  user: (id: string) =>
    request<{
      user: Record<string, unknown>;
      guides: { id: string; title: string; city: string; created_at: string }[];
      followers: { id: string; name: string }[];
    }>(`/api/admin/users/${encodeURIComponent(id)}`),

  comments: (params: { q?: string; limit?: number; offset?: number } = {}) =>
    request<Paged<CommentRow>>(`/api/admin/comments${qs(params)}`),

  conversations: (params: { limit?: number; offset?: number } = {}) =>
    request<Paged<ConversationRow>>(`/api/admin/conversations${qs(params)}`),

  conversation: (id: string) =>
    request<{
      conversation: {
        id: string;
        members: { id: string; name: string }[];
        createdAt: string;
      };
      messages: { id: string; senderId: string; text: string; createdAt: string; audio?: unknown; image?: unknown }[];
    }>(`/api/admin/conversations/${encodeURIComponent(id)}`),

  aiChats: (params: { limit?: number; offset?: number } = {}) =>
    request<Paged<AiChatRow>>(`/api/admin/ai-chats${qs(params)}`),

  aiChat: (id: string) =>
    request<{
      chat: { id: string; title: string; userName: string; messages: { role: string; content: string }[] };
    }>(`/api/admin/ai-chats/${encodeURIComponent(id)}`),
};
