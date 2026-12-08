import { api } from '@/api/client';
import type { ChatMessage, ChatRecord, ChatSummary } from '@/types';
import { auth } from '@/stores/auth';

/**
 * AI 对话记录的存储层。
 * - 登录用户：存服务端（换设备也能看到）
 * - 未登录：存 localStorage（刷新不丢，但只在这台浏览器）
 * 两个分支对外暴露同一套方法，页面不用关心存在哪。
 */

const LOCAL_KEY = 'lvx_ai_chats';
const MAX_LOCAL = 30;

type LocalConv = ChatRecord;

function readLocal(): LocalConv[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((c) => c && typeof c.id === 'string') : [];
  } catch {
    return [];
  }
}

function writeLocal(list: LocalConv[]) {
  try {
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify(
        list
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
          .slice(0, MAX_LOCAL),
      ),
    );
  } catch {
    /* 隐私模式 / 配额满时静默失败，不影响聊天 */
  }
}

export const isServerBacked = () => Boolean(auth.user);

export function titleFrom(messages: ChatMessage[], fallback = '新对话') {
  const first = messages.find((m) => m.role === 'user');
  const text = (first?.content || '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 40) : fallback;
}

/** 预览文本：去掉 markdown 记号，只留纯文字 */
export function plainPreview(text = '') {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function localSummary(c: LocalConv): ChatSummary {
  const last = c.messages?.[c.messages.length - 1];
  return {
    id: c.id,
    title: c.title || '新对话',
    count: c.messages?.length || 0,
    preview: plainPreview(last?.content).slice(0, 60),
    updatedAt: c.updatedAt,
  };
}

/* ---------------- 对外接口 ---------------- */

export async function listConversations(): Promise<ChatSummary[]> {
  if (isServerBacked()) {
    const res = await api.aiConversations();
    return res.items;
  }
  return readLocal().map(localSummary);
}

export async function loadConversation(id: string): Promise<ChatRecord | null> {
  if (isServerBacked()) {
    try {
      const res = await api.aiConversation(id);
      return res.conversation;
    } catch {
      return null;
    }
  }
  return readLocal().find((c) => c.id === id) || null;
}

export async function createConversation(messages: ChatMessage[] = []): Promise<ChatRecord> {
  const now = new Date().toISOString();

  if (isServerBacked()) {
    const res = await api.createAiConversation({ messages });
    return res.conversation;
  }

  const conv: LocalConv = {
    id: `local_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    title: titleFrom(messages),
    count: messages.length,
    preview: '',
    messages,
    updatedAt: now,
    createdAt: now,
  };
  writeLocal([conv, ...readLocal()]);
  return conv;
}

export async function saveConversation(
  id: string,
  messages: ChatMessage[],
  title?: string,
): Promise<void> {
  const now = new Date().toISOString();

  if (isServerBacked()) {
    await api
      .updateAiConversation(id, { messages, ...(title ? { title } : {}) })
      .catch(() => undefined);
    return;
  }

  const list = readLocal();
  const target = list.find((c) => c.id === id);
  if (!target) return;
  target.messages = messages;
  if (title) target.title = title;
  else if (!target.title || target.title === '新对话') target.title = titleFrom(messages);
  target.updatedAt = now;
  writeLocal(list);
}

export async function renameConversation(id: string, title: string): Promise<void> {
  const clean = title.trim().slice(0, 40);
  if (!clean) return;

  if (isServerBacked()) {
    await api.updateAiConversation(id, { title: clean });
    return;
  }

  const list = readLocal();
  const target = list.find((c) => c.id === id);
  if (!target) return;
  target.title = clean;
  target.updatedAt = new Date().toISOString();
  writeLocal(list);
}

export async function deleteConversation(id: string): Promise<void> {
  if (isServerBacked()) {
    await api.deleteAiConversation(id).catch(() => undefined);
    return;
  }
  writeLocal(readLocal().filter((c) => c.id !== id));
}

/**
 * 登录后把本地存的对话搬到服务端，只搬一次。
 * 没登录时聊的内容不会因为登录就消失。
 */
export async function migrateLocalToServer(userId: string): Promise<number> {
  const flagKey = `lvx_ai_migrated_${userId}`;
  if (localStorage.getItem(flagKey)) return 0;

  const local = readLocal();
  if (!local.length) {
    localStorage.setItem(flagKey, '1');
    return 0;
  }

  let moved = 0;
  for (const conv of local) {
    try {
      const res = await api.createAiConversation({ messages: conv.messages });
      await api.updateAiConversation(res.conversation.id, {
        title: conv.title || titleFrom(conv.messages),
        messages: conv.messages,
      });
      moved += 1;
    } catch {
      /* 单条失败就跳过，不阻塞登录 */
    }
  }

  if (moved) localStorage.removeItem(LOCAL_KEY);
  localStorage.setItem(flagKey, '1');
  return moved;
}
