// 피드백을 디스코드로 전달한다 (Cloudflare Pages Functions, POST /api/feedback)
// 웹후크 주소는 Cloudflare의 암호 변수 DISCORD_WEBHOOK에만 둔다
const reply = (status) => new Response(null, { status });

export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403);

  const raw = await request.text();
  if (raw.length > 8000) return reply(413);
  let body;
  try { body = JSON.parse(raw); } catch { return reply(400); }
  if (body?.website) return reply(204); // 사람에게는 안 보이는 칸. 채워져 있으면 스팸으로 보고 버림

  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > 1000) return reply(400);
  if (!env.DISCORD_WEBHOOK) return reply(503);

  const lang = body.lang === 'ja' ? '일본어' : '한국어';
  const size = /^\d{2,5}x\d{2,5}$/.test(body.size) ? body.size : '-';
  try {
    const res = await fetch(env.DISCORD_WEBHOOK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: '한일 달력 피드백',
        allowed_mentions: { parse: [] }, // @everyone 같은 호출 막기
        embeds: [{ description: text, footer: { text: `${lang} · 화면 ${size}` }, timestamp: new Date().toISOString() }],
      }),
    });
    return reply(res.ok ? 204 : 502);
  } catch {
    return reply(502);
  }
}
