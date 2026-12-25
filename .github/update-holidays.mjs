// 공개 공휴일 자료와 달력을 비교해, 달력에 없는 날을 index.html의 EXTRA에 넣는다.
//   node .github/update-holidays.mjs          EXTRA 갱신
//   node .github/update-holidays.mjs --check  달력에는 있는데 자료에는 없는 날이 있으면 실패(직접 확인 필요)
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'index.html';
const KR_URL = 'https://calendars.icloud.com/holidays/kr_ko.ics'; // 애플의 한국 공휴일 구독 캘린더
const JP_URL = 'https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv'; // 일본 내각부
const START = '2026-10-01'; // 달력이 시작하는 날
const MAX_NEW = 10; // 한 번에 이보다 많이 늘면 자료가 이상한 것으로 보고 멈춤

const get = async (url, encoding) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return new TextDecoder(encoding).decode(await res.arrayBuffer());
};
const day = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function parseKr(text) {
  const out = {};
  for (const ev of text.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1)) {
    const date = ev.match(/DTSTART[^:\r\n]*:(\d{4})(\d{2})(\d{2})/);
    const name = ev.match(/SUMMARY[^:\r\n]*:([^\r\n]*)/);
    if (!date || !name) continue;
    const years = +(ev.match(/RRULE:FREQ=YEARLY;COUNT=(\d+)/)?.[1] ?? 1);
    for (let i = 0; i < years; i++) out[day(+date[1] + i, date[2], date[3])] = krName(name[1].trim());
  }
  return out;
}
function krName(n) {
  const election = n.match(/(대통령|국회의원|지방) ?선거/);
  if (election) return `${election[1]} 선거일`;
  const sub = n.match(/^(.+?) ?\(대체 ?(?:휴일|공휴일)\)$/);
  return sub ? `대체공휴일(${sub[1]})` : n;
}
function parseJp(text) {
  const out = {};
  for (const line of text.trim().split(/\r?\n/).slice(1)) {
    const m = line.match(/^(\d{4})\/(\d+)\/(\d+),(.+)$/);
    if (m) out[day(m[1], m[2], m[3])] = `${m[4].trim()} · 일본 공휴일`;
  }
  return out;
}

const html = readFileSync(FILE, 'utf8');
const EXTRA_LINE = /^const EXTRA=(\{.*\});(?=\r?$)/m;
const old = JSON.parse(html.match(EXTRA_LINE)[1]);

// 달력의 계산 코드를 그대로 실행해, 규칙만으로 나온 공휴일을 얻는다
const code = html.slice(html.indexOf('const LUNAR='), html.indexOf('const $=id=>')).replace(EXTRA_LINE, 'const EXTRA={kr:{},jp:{}};');
const rule = new Function(`${code};return {kr:KR,jp:JP};`)();

const feed = { kr: parseKr(await get(KR_URL, 'utf-8')), jp: parseJp(await get(JP_URL, 'shift_jis')) };
const today = new Date().toISOString().slice(0, 10);
const thisYear = +today.slice(0, 4);
// 화면에 들어가는 글자라 한글·일본어·숫자와 몇 가지 기호만 허용한다
const SAFE = /^[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー0-9 ()·・]{1,30}$/u;

const next = { kr: {}, jp: {} };
const missing = [];
for (const c of ['kr', 'jp']) {
  const count = (y) => Object.keys(feed[c]).filter((k) => k.startsWith(`${y}-`)).length;
  if (count(thisYear) < 13) throw new Error(`${c}: 올해 자료가 ${count(thisYear)}건뿐이라 멈춥니다.`);

  // 지난 날은 자료에서 사라질 수 있으니 그대로 두고, 앞으로의 날은 자료에 맞춘다
  const all = Object.entries(old[c]).filter(([k]) => k < today);
  for (const [k, name] of Object.entries(feed[c])) {
    if (k < START || rule[c][k] || (k < today && old[c][k])) continue;
    if (!SAFE.test(name)) throw new Error(`${c} ${k}: 이름에 허용하지 않는 글자가 있습니다.`);
    all.push([k, name]);
  }
  next[c] = Object.fromEntries(all.sort(([a], [b]) => (a < b ? -1 : 1)));

  // 자료가 있는 해 중 올해와 내년만 비교한다
  for (const y of [thisYear, thisYear + 1]) {
    if (count(y) < 13) continue;
    missing.push(...Object.keys(rule[c]).filter((k) => k.startsWith(`${y}-`) && k >= today && !feed[c][k]).map((k) => `${c} ${k} ${rule[c][k]}`));
  }
}

if (process.argv.includes('--check')) {
  if (missing.length) {
    console.log(`::error::달력에는 있지만 공개 자료에는 없는 날입니다. 법이 바뀌었는지 확인해 주세요: ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log('달력과 공개 자료가 같습니다.');
} else {
  const added = ['kr', 'jp'].flatMap((c) => Object.keys(next[c]).filter((k) => !old[c][k]).map((k) => `${c} ${k} ${next[c][k]}`));
  if (added.length > MAX_NEW) throw new Error(`새로 추가할 날이 ${added.length}건이라 멈춥니다: ${added.join(', ')}`);
  const line = `const EXTRA=${JSON.stringify(next)};`;
  if (html.match(EXTRA_LINE)[0] === line) console.log('바뀐 날이 없습니다.');
  else {
    writeFileSync(FILE, html.replace(EXTRA_LINE, () => line));
    console.log(`EXTRA를 고쳤습니다. 추가: ${added.join(', ') || '없음'}`);
  }
}
