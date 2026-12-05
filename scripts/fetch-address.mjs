/**
 * 拉取源站越南行政区划（省级 + 坊/社级），用于结账页地址选择，与源站字段一致：
 *   /mobile/v4/common/districts?is_inner_hcm=0         → 34 个省市（province_id + name）
 *   /mobile/v3/common/wards?province_id=<id>           → 该省市下的坊/社（id + name）
 * 输出：data/address.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { curlGet } from './fetch-lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data');
fs.mkdirSync(DATA, { recursive: true });

function get(url) {
  const r = curlGet(url, { timeout: 60, headers: { Referer: 'https://hasaki.vn/checkout' } });
  if (r.status !== 200) return null;
  try { return JSON.parse(r.body); } catch (e) { return null; }
}

const d = get('https://hasaki.vn/mobile/v4/common/districts?is_inner_hcm=0');
const provinces = (d && d.data && d.data.districts) || [];
if (!provinces.length) { console.error('省份列表为空'); process.exit(1); }
console.log('province count', provinces.length);

const out = [];
for (const p of provinces) {
  const pid = Number(p.province_id || p.id);
  const name = String(p.name || '').trim();
  if (!pid || !name) continue;

  let wards = [];
  for (let attempt = 0; attempt < 3 && !wards.length; attempt++) {
    const w = get('https://hasaki.vn/mobile/v3/common/wards?province_id=' + pid);
    wards = (w && w.data && w.data.wards) || [];
    if (!wards.length) await new Promise((r) => setTimeout(r, 600));
  }
  const list = wards
    .map((x) => ({ id: Number(x.id), name: String(x.name || '').trim() }))
    .filter((x) => x.id && x.name);
  out.push({ id: pid, name, wards: list });
  console.log('  ' + pid + ' ' + name.padEnd(28) + ' wards=' + list.length);
  await new Promise((r) => setTimeout(r, 250));
}

const total = out.reduce((s, x) => s + x.wards.length, 0);
fs.writeFileSync(path.join(DATA, 'address.json'), JSON.stringify({ v: 1, provinces: out }));
console.log('\ndata/address.json ok | provinces', out.length, '| wards', total,
  '|', (fs.statSync(path.join(DATA, 'address.json')).size / 1024).toFixed(0), 'KB');
