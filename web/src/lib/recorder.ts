/**
 * 语音录制：优先用 MediaRecorder + 系统支持的编码，
 * 录完返回 Blob + 实际时长（用计时器算，比读元数据稳）。
 */

export interface RecordResult {
  blob: Blob;
  duration: number; // 秒
}

export interface Recorder {
  /** 停止并返回录音数据 */
  stop: () => Promise<RecordResult | null>;
  /** 取消，不返回数据 */
  cancel: () => void;
  /** 已录制秒数 */
  elapsed: () => number;
  mimeType: string;
}

const CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

export function voiceSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function pickMime() {
  for (const type of CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      /* 忽略 */
    }
  }
  return '';
}

/** 请求麦克风并开始录制。失败时抛出可读的错误 */
export async function startRecording(): Promise<Recorder> {
  if (!voiceSupported()) {
    throw new Error('当前浏览器不支持录音，换个浏览器或检查是否用了 https / localhost');
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    const name = (err as Error).name;
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new Error('麦克风权限被拒绝，请在浏览器地址栏允许后重试');
    }
    if (name === 'NotFoundError') throw new Error('没有找到麦克风设备');
    throw new Error(`无法打开麦克风：${(err as Error).message}`);
  }

  const mimeType = pickMime();
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType })
    : new MediaRecorder(stream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const startedAt = Date.now();
  recorder.start(200);

  const cleanup = () => {
    for (const t of stream.getTracks()) t.stop();
  };

  const finish = () =>
    new Promise<RecordResult | null>((resolve) => {
      const duration = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

      recorder.onstop = () => {
        cleanup();
        if (!chunks.length) {
          resolve(null);
          return;
        }
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        resolve(blob.size > 0 ? { blob, duration } : null);
      };

      if (recorder.state === 'inactive') {
        cleanup();
        resolve(null);
        return;
      }
      recorder.stop();
    });

  return {
    stop: finish,
    cancel: () => {
      try {
        if (recorder.state !== 'inactive') {
          recorder.onstop = null;
          recorder.stop();
        }
      } catch {
        /* 忽略 */
      }
      cleanup();
    },
    elapsed: () => Math.round((Date.now() - startedAt) / 1000),
    mimeType: recorder.mimeType || 'audio/webm',
  };
}

/** 秒数格式化：3 → 0:03，75 → 1:15 */
export function formatSeconds(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
