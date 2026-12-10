// 轻量接口冒烟测试：node scripts/smoke.mjs
const BASE = process.env.BASE || 'http://localhost:8787';

const ok = (label, cond, extra = '') =>
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`);

const skip = (label, why) => console.log(`SKIP  ${label}  ${why}`);

async function json(path, init) {
  const res = await fetch(BASE + path, init);
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

const h = await json('/api/health');
ok('health', h.data.ok === true, JSON.stringify(h.data));

const list = await json('/api/guides?sort=hot');
const baseline = list.data.total;
ok('guides list', baseline >= 1, `total=${baseline}`);

// 动态挑一篇带路线的攻略做详情校验，避免硬编码 id 随数据增删失效
const sampleId = list.data.items.find((g) => g.id)?.id;
const detail = await json(`/api/guides/${sampleId}`);
ok(
  'guide detail',
  detail.status === 200 && detail.data?.id === sampleId,
  `${(detail.data?.title || '').slice(0, 12)}…`,
);

const routeBody = {
  mode: 'bicycling',
  city: '大理',
  stops: [
    { name: '大理古城', lng: 100.1647, lat: 25.6935 },
    { name: '才村码头', lng: 100.169, lat: 25.71 },
    { name: '喜洲古镇', lng: 100.123, lat: 25.845 },
    { name: '双廊古镇', lng: 100.185, lat: 25.908 },
  ],
};

for (const mode of ['driving', 'transit', 'walking', 'bicycling']) {
  const { data } = await json('/api/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...routeBody, mode }),
  });
  ok(
    `route ${mode}`,
    data.polyline?.length > 2 && data.duration > 0,
    `dist=${(data.distance / 1000).toFixed(1)}km dur=${(data.duration / 60).toFixed(0)}min steps=${data.steps.length}`,
  );
}

const places = await json('/api/places?keyword=' + encodeURIComponent('喜洲'));
ok('places search', places.data.items.length > 0, places.data.items[0]?.name);

/* ---------------- 需要登录的部分 ---------------- */
const cfg = await json('/api/config');
const mailOn = Boolean(cfg.data.mailEnabled);

if (mailOn) {
  skip('登录 / 发布 / 删除', '当前 mailEnabled=true，验证码发到邮箱，脚本读不到（e2e 同理）');
} else {
  const testEmail = `smoke-${Date.now().toString(36)}@example.com`;
  const codeRes = await json('/api/auth/code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: testEmail }),
  });
  ok(
    '发送验证码',
    codeRes.status === 200 && Boolean(codeRes.data.devCode),
    codeRes.data.devCode || codeRes.data.error,
  );

  const loginRes = await json('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: testEmail, code: codeRes.data.devCode }),
  });
  ok('邮箱登录', loginRes.status === 200 && Boolean(loginRes.data.token), loginRes.data.user?.email);
  const token = loginRes.data.token;
  const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const created = await json('/api/guides', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      title: '冒烟测试攻略：从喜洲到双廊',
      content: '## 说明\n这是一条自动化测试写入的攻略，用来验证发布接口。\n\n- 骑行 2 小时\n- 沿途有咖啡',
      city: '大理',
      tags: ['骑行', '测试'],
      route: {
        mode: 'bicycling',
        stops: [
          { name: '喜洲古镇', lng: 100.123, lat: 25.845 },
          { name: '双廊古镇', lng: 100.185, lat: 25.908 },
        ],
      },
    }),
  });
  ok('create guide', created.status === 201, created.data.id);
  ok('author 来自登录用户', Boolean(created.data.author?.id), created.data.author?.name);

  const like = await json(`/api/guides/${created.data.id}/like`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ liked: true }),
  });
  ok('like guide', like.data?.stats?.likes === 1, `likes=${like.data?.stats?.likes}`);

  const fav = await json(`/api/guides/${created.data.id}/favorite`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ on: true }),
  });
  ok('favorite guide', fav.status === 200 && fav.data.favorites.includes(created.data.id), JSON.stringify(fav.data.favorites));

  const noAuth = await json('/api/guides', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '未登录发布', content: 'x'.repeat(30) }),
  });
  ok('未登录发布被拒绝', noAuth.status === 401, `status=${noAuth.status}`);

  const del = await fetch(`${BASE}/api/guides/${created.data.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  ok('delete guide', del.ok, `status=${del.status}`);

  const after = await json('/api/guides');
  ok('guide count restored', after.data.total === baseline, `total=${after.data.total}`);
}

/* ---------------- AI 流式 ---------------- */
const res = await fetch(BASE + '/api/ai/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ messages: [{ role: 'user', content: '大理两天怎么骑电动车环湖？' }] }),
});
const text = await res.text();
const deltas = text.split('\n\n').filter((b) => b.startsWith('event: delta')).length;
ok('ai stream', deltas > 10, `chunks=${deltas}, bytes=${text.length}`);
const sample = text
  .split('\n\n')
  .filter((b) => b.startsWith('event: delta'))
  .slice(0, 12)
  .map((b) => JSON.parse(b.split('data: ')[1]).delta)
  .join('');
console.log('     AI 开头：' + sample.replace(/\n/g, ' '));
