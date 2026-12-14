// Tiny OG-tag injector for /blog/:slug (replaces the Vercel function api/og.js).
// No dependencies. Reads dist/index.html from the same release, fetches the post from Supabase
// (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY from the process env or shared/.env) and injects OG meta.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const INDEX = process.env.AHC_INDEX_HTML || join(here, '..', 'dist', 'index.html');
const ENV_FILE = process.env.AHC_ENV_FILE || '/var/www/ahc/website/shared/.env';
const PORT = Number(process.env.AHC_OG_PORT || 3300);
const HOST = '127.0.0.1';
const SITE_URL = 'https://www.ayusyahealthcare.com';

// Minimal .env loader (KEY=VALUE, optional quotes); real env vars win.
if (existsSync(ENV_FILE)) {
  for (const line of readFileSync(ENV_FILE, 'utf-8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    process.env[m[1]] ??= m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
if (!supabaseUrl || !supabaseKey) console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (shared/.env): OG tags will fall back to defaults');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function fetchBlog(slug) {
  if (!supabaseUrl || !supabaseKey) return null;
  try {
    const r = await fetch(
      `${supabaseUrl}/rest/v1/blogs?slug=eq.${encodeURIComponent(slug)}&status=eq.Published&select=title,seo_title,seo_description,featured_image,category,author`,
      { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, Accept: 'application/json' }, signal: AbortSignal.timeout(5000) },
    );
    const rows = await r.json();
    return Array.isArray(rows) ? rows[0] || null : null;
  } catch (e) {
    console.error('Supabase fetch failed:', e.message);
    return null;
  }
}

function render(html, slug, blog) {
  const title = blog ? `${blog.seo_title || blog.title} | Ayusya Health Care` : 'Ayusya Health Care | Best Home Health Care in Chennai & Madurai';
  const desc = blog
    ? blog.seo_description || ''
    : 'Ayusya Health Care provides the best home health care services in Chennai & Madurai.';
  let image = blog?.featured_image || `${SITE_URL}/favicon.jpeg`;
  if (!image.startsWith('http')) image = `${SITE_URL}${image}`;
  const t = esc(title), d = esc(desc), i = esc(image), u = esc(`${SITE_URL}/blog/${slug}`);
  const tags = `
    <meta property="og:type" content="article" />
    <meta property="og:title" content="${t}" />
    <meta property="og:description" content="${d}" />
    <meta property="og:image" content="${i}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="${u}" />
    <meta property="og:site_name" content="Ayusya Health Care" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${t}" />
    <meta name="twitter:description" content="${d}" />
    <meta name="twitter:image" content="${i}" />`;
  return html.includes('</head>') ? html.replace('</head>', () => `${tags}\n  </head>`) : `<head>${tags}</head>` + html;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(existsSync(INDEX) ? '{"status":"ok"}' : '{"status":"no-index"}');
  }
  const m = url.pathname.match(/^\/blog\/([^/]+)\/?$/);
  if (req.method !== 'GET' && req.method !== 'HEAD' || !m) { res.writeHead(404); return res.end('Not found'); }
  let slug;
  try { slug = decodeURIComponent(m[1]); } catch { res.writeHead(400); return res.end('Bad request'); }
  let html;
  try { html = readFileSync(INDEX, 'utf-8'); } catch { res.writeHead(500); return res.end('index.html not found'); }
  const blog = await fetchBlog(slug);
  if (!blog) console.error('No blog found for slug:', slug);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate', 'X-Robots-Tag': 'noindex' });
  res.end(req.method === 'HEAD' ? undefined : render(html, slug, blog));
}).listen(PORT, HOST, () => console.log(`ahc og server on ${HOST}:${PORT}, index=${INDEX}`));
