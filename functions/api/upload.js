// POST /api/upload  (Cloudflare Pages Function)
//
// The site sits behind Cloudflare Access, so every request already carries the
// signed-in user's email in `Cf-Access-Authenticated-User-Email`. We only accept
// uploads from emails listed in the UPLOAD_ALLOWED env var (comma separated).
//
// Bindings / env (set in the Pages project, NOT in this repo):
//   INBOX           R2 bucket binding (bucket: sop-inbox)
//   UPLOAD_ALLOWED  "simon@...,jarrod@...,dave@...,b.miller@pag.earth"
//   NOTIFY_TO       "b.miller@pag.earth"
//   RESEND_API_KEY  secret; if missing, the upload still saves and the email is skipped
//
// Nothing here publishes anything. An upload is a request that waits in R2 until
// the site owner reviews it and merges a branch.

const MAX_BYTES = 25 * 1024 * 1024;
const EXT_OK = ['docx', 'pdf', 'pptx', 'xlsx', 'md', 'txt', 'png', 'jpg', 'jpeg'];
const KINDS = ['add', 'replace', 'remove'];

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function cleanName(name) {
  const base = String(name).split(/[\\/]/).pop().replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120);
  return base || 'file';
}

export async function onRequestPost({ request, env }) {
  const email = (request.headers.get('Cf-Access-Authenticated-User-Email') || '').toLowerCase();
  if (!email) return json({ error: 'Not signed in.' }, 401);

  const allowed = (env.UPLOAD_ALLOWED || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(email)) return json({ error: 'Your account is not set up to upload. Ask Brandon.' }, 403);
  if (!env.INBOX) return json({ error: 'Storage is not configured.' }, 500);

  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: 'Bad form data.' }, 400);
  }

  const kind = String(form.get('kind') || '');
  const book = String(form.get('book') || '').slice(0, 80);
  const target = String(form.get('target') || '').slice(0, 200);
  const notes = String(form.get('notes') || '').slice(0, 2000);
  if (!KINDS.includes(kind)) return json({ error: 'Pick add, replace or remove.' }, 400);
  if (!book) return json({ error: 'Pick a book.' }, 400);
  if (kind !== 'add' && !target) return json({ error: 'Say which page or doc this applies to.' }, 400);

  const files = form.getAll('files').filter((f) => f && typeof f === 'object' && f.size > 0);
  if (kind !== 'remove' && files.length === 0) return json({ error: 'Attach at least one file.' }, 400);
  if (files.length > 10) return json({ error: 'Max 10 files per request.' }, 400);

  const id = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${crypto.randomUUID().slice(0, 8)}`;
  const saved = [];
  for (const f of files) {
    const name = cleanName(f.name);
    const ext = name.split('.').pop().toLowerCase();
    if (!EXT_OK.includes(ext)) return json({ error: `File type .${ext} is not allowed.` }, 400);
    if (f.size > MAX_BYTES) return json({ error: `${name} is over 25 MB.` }, 400);
    await env.INBOX.put(`inbox/${id}/${name}`, f.stream(), {
      httpMetadata: { contentType: f.type || 'application/octet-stream' },
    });
    saved.push({ name, size: f.size });
  }

  const meta = { id, status: 'new', kind, book, target, notes, by: email, at: new Date().toISOString(), files: saved };
  await env.INBOX.put(`inbox/${id}/request.json`, JSON.stringify(meta, null, 2), {
    httpMetadata: { contentType: 'application/json' },
  });

  let emailed = false;
  if (env.RESEND_API_KEY && env.NOTIFY_TO) {
    const origin = new URL(request.url).origin;
    const html =
      `<p><b>${esc(email)}</b> submitted a <b>${esc(kind)}</b> request for <b>${esc(book)}</b>.</p>` +
      (target ? `<p>Target: ${esc(target)}</p>` : '') +
      (notes ? `<p>Notes: ${esc(notes)}</p>` : '') +
      `<p>Files: ${saved.map((s) => esc(s.name)).join(', ') || 'none'}</p>` +
      `<p>Request ID: <code>${esc(id)}</code></p>` +
      `<p><a href="${origin}/api/inbox">Open the inbox</a></p>` +
      `<p>Nothing is live. Run /ingest ${esc(id)} to build the draft branch.</p>`;
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: env.NOTIFY_FROM || 'Field SOPs <onboarding@resend.dev>',
          to: env.NOTIFY_TO.split(',').map((s) => s.trim()),
          subject: `SOP ${kind} request: ${book} (${email})`,
          html,
        }),
      });
      emailed = r.ok;
    } catch {
      emailed = false;
    }
  }

  return json({ ok: true, id, emailed });
}
