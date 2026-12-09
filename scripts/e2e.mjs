// 端到端验证：真实浏览器跑一遍核心流程并截图
// node scripts/e2e.mjs [baseUrl]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/* ---- 生成测试用渐变小图（避免依赖外部素材） ---- */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
function makePng(w, h, top, bottom) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    const off = y * (w * 3 + 1);
    raw[off] = 0;
    const t = h === 1 ? 0 : y / (h - 1);
    const r = Math.round(top[0] + (bottom[0] - top[0]) * t);
    const g = Math.round(top[1] + (bottom[1] - top[1]) * t);
    const b = Math.round(top[2] + (bottom[2] - top[2]) * t);
    for (let x = 0; x < w; x += 1) {
      const p = off + 1 + x * 3;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const BASE = process.argv[2] || 'http://localhost:5173';
const SHOTS = path.resolve('shots');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
fs.mkdirSync(SHOTS, { recursive: true });

const problems = [];
let token = '';
/** 配了真实邮箱时，验证码发到邮箱，脚本读不到，登录/发布相关用例跳过 */
const mailOn = await fetch(`${BASE.replace('5173', '8787')}/api/config`)
  .then((r) => r.json())
  .then((c) => Boolean(c.mailEnabled))
  .catch(() => false);
const log = (...a) => console.log(...a);

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-first-run', '--no-default-browser-check', '--font-render-hinting=none'],
});

const page = await browser.newPage();
page.on('console', (msg) => {
  if (msg.type() === 'error') problems.push(`[console] ${msg.text()}`);
});
page.on('pageerror', (err) => problems.push(`[pageerror] ${err.message}`));
page.on('response', (res) => {
  if (res.status() >= 400) problems.push(`[http ${res.status()}] ${res.url().slice(0, 140)}`);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function go(url) {
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
  await sleep(400);
}

const text = (sel) => page.$eval(sel, (el) => el.innerText.trim()).catch(() => null);
const count = (sel) => page.$$eval(sel, (els) => els.length).catch(() => 0);

let failures = 0;
function check(label, ok, extra = '') {
  if (!ok) failures += 1;
  log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`);
}

try {
  /* ---------------- 桌面：首页 ---------------- */
  await page.setViewport({ width: 1440, height: 980, deviceScaleFactor: 2 });
  await go(BASE + '/');
  const cards = await count('.gcard');
  check('首页卡片渲染', cards >= 8, `cards=${cards}`);
  const heroTitle = await text('.hero h1');
  check('Hero 标题', Boolean(heroTitle?.includes('走成自己的攻略')), heroTitle?.replace(/\n/g, ' '));
  await page.screenshot({ path: path.join(SHOTS, 'e2e-home.png') });

  /* ---------------- 搜索 ---------------- */
  await page.type('.search input', '大理');
  await page.keyboard.press('Enter');
  await sleep(700);
  const filtered = await count('.gcard');
  check('搜索「大理」过滤', filtered >= 1 && filtered < cards, `cards=${filtered}`);
  await go(BASE + '/');

  /* ---------------- 登录与鉴权 ---------------- */
  if (mailOn) {
    console.log('SKIP  登录 / 发布流程  当前 mailEnabled=true，验证码发到邮箱，脚本读不到');
  } else {
    await page.evaluate(() => localStorage.clear());
    await go(BASE + '/publish');
    const guarded = await page.evaluate(() => location.pathname + location.search);
    check('未登录访问发布页被拦截', guarded.startsWith('/login'), guarded);

    // 未登录点收藏，同样跳登录
    await go(BASE + '/guide/g_xihu');
    await page.waitForSelector('.actions .act', { timeout: 10000 });
    await page.$$eval('.actions .act', (els) => {
      const btn = els.find((e) => e.innerText.includes('收藏'));
      if (btn) btn.click();
    });
    await sleep(600);
    const guardFav = await page.evaluate(() => location.pathname + location.search);
    check('未登录收藏跳登录', guardFav.startsWith('/login?redirect='), guardFav);

    // 每次跑用新邮箱，避免上一次的收藏状态影响判断
    const testEmail = `e2e-${Date.now().toString(36)}@example.com`;
    await go(BASE + '/login');
    await page.type('.input-row input', testEmail);
    await page.click('.send');
    await page.waitForSelector('.dev-code b', { timeout: 10000 });
    const devCode = await page.$eval('.dev-code b', (el) => el.innerText.trim());
    await page.type('.code-real', devCode);
    await page.click('.submit');
    await page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 15000 });
    token = await page.evaluate(() => localStorage.getItem('lvx_token'));
    check('邮箱验证码登录', Boolean(token), `code=${devCode} ${testEmail}`);
  }

  /* ---------------- 详情页 ---------------- */
  await go(BASE + '/guide/g_dali');
  await page.waitForSelector('.route-card', { timeout: 10000 });
  // 路线是进页面后异步向高德请求的，要等分段渲染出来再断言
  await page
    .waitForFunction(() => document.querySelectorAll('.leg').length >= 1, { timeout: 45000 })
    .catch(() => undefined);
  const stops = await count('.stop');
  check('路线途经点', stops === 4, `stops=${stops}`);

  const legs = await page.$$eval('.leg', (els) =>
    els.map((e) => e.querySelector('.mode')?.innerText || ''),
  );
  check('分段路线（每段一种工具）', legs.length === 3, `legs=${legs.length}: ${legs.join('/')}`);
  check('分段方式可不同', new Set(legs).size > 1, legs.join(' | '));

  const badges = await page.$$eval('.leg-badge', (els) =>
    els.map((e) => e.innerText.replace(/\n/g, ' ')),
  );
  check('地图上标注每段工具', badges.length >= 2, badges.join(' | '));

  const summaryText = await text('.summary');
  check('总览显示混合交通', Boolean(summaryText?.includes('混合')), summaryText?.split('\n').slice(0, 4).join(' '));

  const stepCount = await count('.timeline .step');
  check('路线步骤渲染', stepCount >= 3, `steps=${stepCount}`);
  const mapLabels = await count('.schematic svg text');
  check('SVG 地图标记', mapLabels >= 4, `labels=${mapLabels}`);

  if (!mailOn) {
    // 登录后收藏应该生效
    await page.$$eval('.actions .act', (els) => {
      const btn = els.find((e) => e.innerText.includes('收藏'));
      if (btn) btn.click();
    });
    await sleep(800);
    const actTexts = await page.$$eval('.actions .act', (els) =>
      els.map((e) => e.innerText.replace(/\n/g, ' ')),
    );
    check('登录后收藏成功', actTexts.some((t) => t.includes('已收藏')), actTexts.join(' | '));
  }

  await page.screenshot({ path: path.join(SHOTS, 'e2e-detail.png'), fullPage: true });

  /* ---------------- AI 对话 ---------------- */
  await page.setViewport({ width: 1440, height: 980, deviceScaleFactor: 2 });
  await go(BASE + '/chat');
  await page.type('.composer textarea', '大理两天怎么骑电动车环湖？');
  await page.keyboard.press('Enter');
  await sleep(500);
  // 真实模型首字可能 5-10 秒、整段 20-30 秒，超时给足
  await page.waitForFunction(
    () => {
      const el = document.querySelector('.msg.assistant .md');
      return el && el.innerText.length > 120;
    },
    { timeout: 120000 },
  );
  const answer = await text('.msg.assistant .md');
  check('AI 流式回答', (answer?.length || 0) > 120, `${answer?.length} 字符`);
  const sources = await count('.src-card');
  check('AI 引用攻略卡片', sources >= 1, `sources=${sources}`);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-chat.png') });

  // 对话记录：自动保存 + 刷新后还在 + 抽屉能打开
  // 先等流式结束（caret 消失），否则保存还没发生
  await page
    .waitForFunction(() => !document.querySelector('.caret'), { timeout: 120000 })
    .catch(() => undefined);
  await sleep(1500);
  const convRows = await count('.side-conv');
  check('AI 对话自动保存', convRows >= 1, `convs=${convRows}`);

  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(1600);
  const restoredMsgs = await count('.msg');
  check('刷新后对话还在', restoredMsgs >= 2, `msgs=${restoredMsgs}`);

  await page.evaluate(() => document.querySelector('.history-btn')?.click());
  await sleep(600);
  const drawerRows = await count('.drawer-row');
  check('对话记录抽屉', drawerRows >= 1, `rows=${drawerRows}`);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-chat-drawer.png') });
  await page.evaluate(() => document.querySelector('.drawer-close')?.click());
  await sleep(300);

  /* ---------------- 发布攻略 ---------------- */
  if (mailOn) {
    console.log('SKIP  发布流程  需要登录，mailEnabled=true 时脚本拿不到验证码');
  } else {
  await go(BASE + '/publish');

  // 三张测试图片：上传 → 缩略图 → 首张为封面
  const tmpImages = [
    [[255, 190, 170], [255, 110, 90]],
    [[160, 205, 245], [55, 115, 195]],
    [[205, 235, 205], [90, 150, 115]],
  ].map(([top, bottom], i) => {
    const p = path.join(SHOTS, `.test-img-${i}.png`);
    fs.writeFileSync(p, makePng(240, 320, top, bottom));
    return p;
  });

  const fileInput = await page.$('input[type="file"][multiple]');
  await fileInput.uploadFile(...tmpImages);
  await page.waitForFunction(
    () => document.querySelectorAll('.img-tile').length === 3,
    { timeout: 30000 },
  );
  check('发布页多图上传', true, '3 张');
  const coverFlag = await text('.img-tile .cover-flag');
  check('首图自动标记封面', coverFlag === '封面', coverFlag);

  const uploadBlock = await page.$('.block');
  if (uploadBlock) await uploadBlock.screenshot({ path: path.join(SHOTS, 'e2e-upload.png') });

  // 把第 2 张设为封面，验证重排
  await page.$$eval('.img-tile', (els) => {
    const btn = els[1]?.querySelector('button[title="设为封面"]');
    if (btn) btn.click();
  });
  await sleep(300);
  const firstSrc = await page.$eval('.img-tile img', (el) => el.getAttribute('src'));
  const reordered = await page.$$eval('.img-tile img', (els) => els.map((e) => e.getAttribute('src')));
  check('设为封面后顺序变化', reordered[0] === firstSrc && reordered.length === 3, firstSrc || '');

  await page.type('.title-input', '端到端测试：喜洲到双廊的黄昏骑行');
  await page.type('.textarea', '## 路线\n从喜洲古镇出发，沿环海西路骑到双廊。\n\n## 花费\n- 电动车 60 元/天\n- 咖啡 30 元');
  const inputs = await page.$$('.field-grid input');
  await inputs[0].type('大理');

  for (const kw of ['喜洲', '双廊']) {
    await page.click('.place-input');
    await page.type('.place-input', kw);
    await page.waitForSelector('.place-item', { timeout: 8000 });
    await sleep(300);
    const first = await page.$('.place-item');
    await first.click();
    await sleep(300);
  }
  const stopRows = await count('.stop-row');
  check('发布页添加地点', stopRows === 2, `stops=${stopRows}`);

  const legRows = await count('.leg-row');
  check('发布页分段选择', legRows === 1, `legs=${legRows}`);

  // 把这一段的交通方式改成「骑行」
  await page.$$eval('.leg-row .leg-opt', (els) => {
    const bike = els.find((e) => e.innerText.includes('骑行'));
    if (bike) bike.click();
  });
  await sleep(2200);

  await page.waitForSelector('.preview-meta', { timeout: 15000 });
  const previewText = await text('.preview-meta');
  check('发布页路线预览', Boolean(previewText?.includes('骑行')), previewText?.replace(/\n/g, ' '));
  await page.screenshot({ path: path.join(SHOTS, 'e2e-publish.png') });

  await page.click('.submit-bar .btn-primary');
  await page.waitForFunction(() => location.pathname.startsWith('/guide/'), { timeout: 20000 });
  await page.waitForSelector('h1', { timeout: 20000 });
  await sleep(800);
  const newTitle = await text('h1');
  check('发布后跳转详情', Boolean(newTitle?.includes('端到端测试')), newTitle);

  await sleep(500);
  const slides = await count('.gallery .slide');
  check('详情页多图图集', slides === 3, `slides=${slides}`);
  const counterText = await text('.gallery .counter');
  check('图集页码', Boolean(counterText?.includes('/ 3')), counterText);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-gallery.png') });

  for (const p of tmpImages) fs.rmSync(p, { force: true });

  const newId = new URL(page.url()).pathname.split('/').pop();
  // 先离开详情页，避免删除与页面请求打架
  await go(BASE + '/');
  const del = await fetch(`${BASE.replace('5173', '8787')}/api/guides/${newId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  check('清理测试攻略', del.ok, `status=${del.status}`);
  }

  /* ---------------- 用户主页 ---------------- */
  await go(BASE + '/user/u_lin');
  await page.waitForSelector('.profile-head h1', { timeout: 10000 });
  const userName = await text('.profile-head h1');
  check('作者主页', userName === '林间有风', userName);
  const userStats = await page.$$eval('.stats .stat', (els) =>
    els.map((e) => e.innerText.replace(/\n/g, ':')),
  );
  check('主页统计含粉丝/关注', userStats.some((s) => s.includes('粉丝')) && userStats.some((s) => s.includes('关注')), userStats.join(' | '));
  const profileGuides = await count('.rows .row');
  check('主页攻略列表', profileGuides >= 1, `rows=${profileGuides}`);

  await page.evaluate(() => [...document.querySelectorAll('.tabs .tab')][1]?.click());
  await sleep(700);
  const followerRows = await count('.user-row');
  check('粉丝列表可打开', followerRows >= 1, `rows=${followerRows}`);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-user.png') });

  /* ---------------- 移动端 ---------------- */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await go(BASE + '/');
  const mobileCards = await count('.gcard');
  check('移动端首页', mobileCards >= 4, `cards=${mobileCards}`);
  const overflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }));
  check('移动端无横向溢出', overflow.scrollW <= overflow.clientW + 1, JSON.stringify(overflow));

  const tabs = await count('.tabbar .tab');
  const tabLabels = await page.$$eval('.tabbar .tab', (els) => els.map((e) => e.innerText.trim()));
  check('底部 Tab 栏', tabs === 4, `tabs=${tabs}`);
  check('包含消息 Tab', tabLabels.some((l) => l.includes('消息')), tabLabels.join(' / '));
  await page.screenshot({ path: path.join(SHOTS, 'm-home.png') });

  // 我的页面
  if (!mailOn) {
    await go(BASE + '/me');
    const meName = await text('h1');
    check('我的页面', Boolean(meName?.startsWith('e2e')), meName);
    const favTabs = await count('.tabs .tab');
    check('我的页签', favTabs === 2, `tabs=${favTabs}`);
    const meStats = await text('.stats');
    check('我的统计', Boolean(meStats?.includes('粉丝') && meStats?.includes('关注')), meStats?.replace(/\n/g, ' '));
    await page.screenshot({ path: path.join(SHOTS, 'm-me.png') });
  }

  await go(BASE + '/guide/g_dali');
  await page.waitForSelector('.route-card');
  await sleep(1200);
  const mapBox = await page.$eval('.route-map', (el) => {
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  });
  check('移动端地图尺寸', mapBox.w > 250 && mapBox.h > 200, JSON.stringify(mapBox));
  await page.screenshot({ path: path.join(SHOTS, 'e2e-mobile-detail.png'), fullPage: true });
} catch (err) {
  failures += 1;
  console.error('EXCEPTION:', err.message);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-error.png') }).catch(() => {});
} finally {
  await browser.close();
}

if (problems.length) {
  console.log('\n浏览器报错：');
  for (const p of [...new Set(problems)].slice(0, 12)) console.log('  ' + p);
}
console.log(`\n${failures === 0 ? '全部通过' : failures + ' 项失败'}`);
process.exit(failures === 0 ? 0 : 1);
