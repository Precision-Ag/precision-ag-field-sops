// GET /api/inbox              -> HTML list of requests (admin only)
// GET /api/inbox?id=X&file=Y  -> download one uploaded file (admin only)
// POST /api/inbox  {id,status} -> mark a request new | building | done | rejected (admin only)
//
// Admin = the emails in the ADMIN_EMAILS env var (comma separated).

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function isAdmin(request, env) {
  const email = (request.headers.get('Cf-Access-Authenticated-User-Email') || '').toLowerCase();
  const admins = (env.ADMIN_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  return email && admins.includes(email);
}

const deny = () => new Response('Forbidden', { status: 403 });
const SAFE = /^[A-Za-z0-9._ -]+$/;

export async function onRequestGet({ request, env }) {
  if (!isAdmin(request, env)) return deny();
  if (!env.INBOX) return new Response('Storage is not configured.', { status: 500 });
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  const file = url.searchParams.get('file');

  if (id && file) {
    if (!SAFE.test(id) || !SAFE.test(file)) return new Response('Bad name', { status: 400 });
    const obj = await env.INBOX.get(`inbox/${id}/${file}`);
    if (!obj) return new Response('Not found', { status: 404 });
    return new Response(obj.body, {
      headers: {
        'content-type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'content-disposition': `attachment; filename="${file}"`,
        'cache-control': 'no-store',
      },
    });
  }

  const listing = await env.INBOX.list({ prefix: 'inbox/', limit: 1000 });
  const reqKeys = listing.objects.map((o) => o.key).filter((k) => k.endsWith('/request.json')).sort().reverse();
  const rows = [];
  for (const k of reqKeys.slice(0, 100)) {
    const o = await env.INBOX.get(k);
    if (!o) continue;
    const m = await o.json();
    const links = (m.files || [])
      .map((f) => `<a href="?id=${encodeURIComponent(m.id)}&file=${encodeURIComponent(f.name)}">${esc(f.name)}</a>`)
      .join('<br>');
    rows.push(
      `<tr><td><code>${esc(m.id)}</code></td><td>${esc(m.status)}</td><td>${esc(m.kind)}</td><td>${esc(m.book)}</td>` +
        `<td>${esc(m.target || '')}</td><td>${esc(m.by)}</td><td>${esc(m.notes || '')}</td><td>${links}</td></tr>`
    );
  }
  const html =
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>SOP inbox</title><style>body{font:14px system-ui;margin:2rem}table{border-collapse:collapse}` +
    `td,th{border:1px solid #ccc;padding:.4rem .6rem;text-align:left;vertical-align:top}</style>` +
    `<h1>SOP inbox</h1><table><tr><th>ID</th><th>Status</th><th>Type</th><th>Book</th><th>Target</th><th>From</th><th>Notes</th><th>Files</th></tr>` +
    (rows.join('') || '<tr><td colspan="8">Empty.</td></tr>') +
    `</table>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

export async function onRequestPost({ request, env }) {
  if (!isAdmin(request, env)) return deny();
  const { id, status } = await request.json().catch(() => ({}));
  if (!id || !SAFE.test(id) || !['new', 'building', 'done', 'rejected'].includes(status)) {
    return new Response('Bad request', { status: 400 });
  }
  const key = `inbox/${id}/request.json`;
  const o = await env.INBOX.get(key);
  if (!o) return new Response('Not found', { status: 404 });
  const m = await o.json();
  m.status = status;
  await env.INBOX.put(key, JSON.stringify(m, null, 2), { httpMetadata: { contentType: 'application/json' } });
  return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
}
