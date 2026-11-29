/**
 * 빌드 뒤 확인 (하나라도 걸리면 실패 → 배포 안 됨)
 *  1. 블로그 글이 하나도 빠지지 않고 페이지가 만들어졌는지
 *  2. 공개 글의 비공개 블록 표시(<!--secret:N-->)마다 원문이 있는지
 *     (DATA_TOKEN이 만료되는 등으로 원문을 못 받으면 잠금 카드가 열리지 않는 채로 나가므로 배포를 막음)
 *  3. 비공개 블록의 원문이 결과물(dist)에 평문으로 들어가지 않았는지 (공개 예정일이 지난 블록은 제외)
 *     - 마크다운 표시를 걷어 낸 글자로 비교. 공개 글에도 있는 줄(예: using namespace std;)은 새는 게 아니므로 뺌
 */
import fs from 'node:fs';
import path from 'node:path';
import { slug } from 'github-slugger';
import { secretBlocks, isReleased, placeholderNumbers } from '../src/lib/md-blocks.mjs';
import crypto from 'node:crypto';
import { SECRETS_DIR, SECRET_PDF_RE } from '../src/lib/secret-config.mjs';

const BLOG = 'src/content/blog';
const errors = [];
const idOf = (rel) => rel.replace(/\.md$/, '').split('/').map((s) => slug(s)).join('/').replace(/\/index$/, '');
function walk(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, base) : [path.relative(base, p).replace(/\\/g, '/')];
  });
}

const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m);
/** 마크다운·HTML 표시를 걷어 낸 글자 (공백은 하나로) */
// 진짜 태그만 걷어 냄 (코드의 'i < n' 같은 < 는 남김). 태그를 먼저 지우고 엔터티를 풂 → 마크다운·결과물이 같게
const TAG = /<!--[\s\S]*?-->|<\/?[a-zA-Z][\w:-]*(?:\s[^<>\n]*)?\/?>/g;
const norm = (s) => decode(s.replace(TAG, ' '))
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/gm, '')
  .replace(/\*\*|__|~~|`|\*|_/g, '')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/\s+/g, ''); // 공백은 모두 뺌 (코드 색 span·인라인 코드 경계에서 공백이 생겨도 같게)

const posts = walk(BLOG).filter((f) => f.endsWith('.md'));
for (const rel of posts) {
  if (!fs.existsSync(path.join('dist/blog', idOf(rel), 'index.html'))) errors.push('글 페이지가 없음: ' + rel);
}

// 2. 표시마다 원문이 있는지
const hasSecrets = fs.existsSync(SECRETS_DIR);
for (const rel of posts) {
  const src = fs.readFileSync(path.join(BLOG, rel), 'utf8');
  const marks = placeholderNumbers(src);
  if (!marks.length) continue;
  if (!hasSecrets) { errors.push(`비공개 블록 원문이 없음 (DATA_TOKEN 시크릿 확인): ${rel}`); continue; }
  const file = path.join(SECRETS_DIR, path.basename(rel));
  const blocks = fs.existsSync(file) ? secretBlocks(fs.readFileSync(file, 'utf8')) : [];
  marks.filter((n) => !blocks[n - 1]).forEach((n) => errors.push(`비공개 블록 원문이 없음: ${rel} #${n}`));
}

// 3. 원문이 평문으로 새지 않았는지
if (hasSecrets) {
  const secretFiles = fs.readdirSync(SECRETS_DIR).filter((f) => f.endsWith('.md'));
  // 공개 글 + 공개 예정일이 지나 풀린 블록 = 원래 공개된 글자 (여기 있는 줄은 새는 게 아님)
  const released = secretFiles.flatMap((name) => {
    const t = fs.readFileSync(path.join(SECRETS_DIR, name), 'utf8');
    return secretBlocks(t).filter((b) => isReleased(b.attrs.until)).map((b) => t.slice(b.innerStart, b.innerEnd));
  });
  const pub = [...posts.map((r) => fs.readFileSync(path.join(BLOG, r), 'utf8')), ...released].map(norm).join('\n');
  const distFiles = walk('dist').filter((f) => /\.(html|xml|json|txt)$/.test(f));
  const dist = distFiles.map((f) => norm(fs.readFileSync(path.join('dist', f), 'utf8'))).join('\n');
  const distRaw = distFiles.map((f) => decode(fs.readFileSync(path.join('dist', f), 'utf8'))).join('\n');
  for (const name of secretFiles) {
    const text = fs.readFileSync(path.join(SECRETS_DIR, name), 'utf8');
    secretBlocks(text).forEach((b, i) => {
      if (isReleased(b.attrs.until)) return;
      const opener = text.slice(b.start, b.innerStart).trim();
      if (b.attrs.pw && distRaw.includes(opener)) errors.push(`비공개 블록 여는 줄(비밀번호 포함)이 결과물에 있음: ${name} #${i + 1}`);
      // 공개 저장소의 Actions 로그는 누구나 보므로 내용은 찍지 않고 줄 번호만
      const startLine = text.slice(0, b.innerStart).split('\n').length;
      text.slice(b.innerStart, b.innerEnd).split('\n').forEach((raw, j) => {
        if (/^\s*(```|~~~|:{3,}|<!--)/.test(raw)) return;
        const l = norm(raw).trim();
        if ([...l].length >= 14 && !pub.includes(l) && dist.includes(l)) errors.push(`비공개 원문이 결과물에 있음: ${name} #${i + 1}, ${startLine + j}번째 줄`);
      });
    });
  }
}

// 4. 잠긴 블록의 PDF가 결과물에 평문 파일로 들어가지 않았는지 (같은 크기의 파일만 내용 비교)
if (hasSecrets) {
  const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
  const bySize = new Map();
  for (const f of walk('dist')) {
    const size = fs.statSync(path.join('dist', f)).size;
    if (!bySize.has(size)) bySize.set(size, []);
    bySize.get(size).push(f);
  }
  for (const name of fs.readdirSync(SECRETS_DIR).filter((f) => f.endsWith('.md'))) {
    const text = fs.readFileSync(path.join(SECRETS_DIR, name), 'utf8');
    secretBlocks(text).forEach((b, i) => {
      if (isReleased(b.attrs.until)) return;
      for (const url of new Set(text.slice(b.innerStart, b.innerEnd).match(SECRET_PDF_RE) || [])) {
        const src = path.join(SECRETS_DIR, decodeURI(url.slice('/_secret/'.length)));
        if (!fs.existsSync(src)) continue;
        const buf = fs.readFileSync(src);
        const h = sha(buf);
        if ((bySize.get(buf.length) || []).some((f) => sha(fs.readFileSync(path.join('dist', f))) === h)) errors.push(`비공개 PDF가 결과물에 평문으로 있음: ${name} #${i + 1}`);
      }
    });
  }
}

if (errors.length) {
  console.error('[check-build] 실패\n' + errors.map((e) => ' - ' + e).join('\n'));
  process.exit(1);
}
console.log('[check-build] 글 ' + posts.length + '개 확인' + (hasSecrets ? ', 비공개 원문 노출 없음' : ''));
