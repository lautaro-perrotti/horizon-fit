import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, '..', 'public');
const app = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(publicDir, 'styles.css'), 'utf8');
const vercel = JSON.parse(fs.readFileSync(path.join(here, '..', 'vercel.json'), 'utf8'));

test('Meta Review mode is presentation-only and requests the real Instagram channel', () => {
  assert.match(app, /metaReviewParams\.get\('mode'\) === 'meta-review'/);
  assert.match(app, /conversationParams\.set\('channel', 'instagram'\)/);
  assert.match(app, /metaReviewEvidence\(c\)/);
  assert.match(app, /message\.productRefs/);
  assert.match(app, /No se cargan respuestas ni productos de ejemplo/);
});

test('Meta Review mode hides simulation controls without deleting the simulator feature', () => {
  assert.match(app, /state\.metaReview \? '.*Vista Meta Review/s);
  assert.match(app, /id="simulate-new"/);
  assert.match(css, /\.meta-review-mode \[data-view="playground"\]\{display:none\}/);
});

test('Preview safety gate remains explicit while API still targets production', () => {
  assert.equal(vercel.rewrites[0].source, '/api/:path*');
  assert.equal(vercel.rewrites[0].destination, 'https://whatsapp.horizonfit.com.ar/api/:path*');
  assert.match(fs.readFileSync(path.join(here, '..', 'docs', 'META_REVIEW_CRITICAL_AUDIT_20261216.md'), 'utf8'), /no se desplegó una Preview/i);
});
