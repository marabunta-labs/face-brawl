// Usage: node scripts/set-site-url.mjs https://your-domain.com
// Replaces the placeholder site URL (https://face-brawl.vercel.app) in the files search engines read.
import fs from 'node:fs';
const url = (process.argv[2] || '').replace(/\/+$/, '');
if (!/^https?:\/\/[^/]+/.test(url)) { console.error('Pass the site URL, e.g. node scripts/set-site-url.mjs https://face-brawl.example.com'); process.exit(1); }
for (const f of ['index.html', 'legal.html', 'sitemap.xml', 'robots.txt']) {
  const s = fs.readFileSync(f, 'utf8').replaceAll('https://face-brawl.vercel.app', url);
  fs.writeFileSync(f, s); console.log('updated', f);
}
