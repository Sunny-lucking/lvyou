/**
 * 语音播放管理：整个页面同一时刻只播放一条语音。
 * 用模块级变量而不是 DOM 查询，因为 new Audio() 创建的元素不在文档树里。
 */

let current: HTMLAudioElement | null = null;

export function playExclusive(audio: HTMLAudioElement) {
  if (current && current !== audio) {
    try {
      current.pause();
      current.currentTime = 0;
    } catch {
      /* 忽略 */
    }
  }
  current = audio;
}

export function clearIfCurrent(audio: HTMLAudioElement) {
  if (current === audio) current = null;
}

export function stopAll() {
  if (!current) return;
  try {
    current.pause();
    current.currentTime = 0;
  } catch {
    /* 忽略 */
  }
  current = null;
}
