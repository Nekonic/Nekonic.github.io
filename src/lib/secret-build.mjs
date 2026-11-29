/**
 * 빌드 때 본문 블록 처리
 *  - remarkBlocks: :::details / :::note 등 컨테이너를 HTML 요소로, 비공개 블록 표시(<!--secret:N-->)를
 *    비공개 저장소의 원문으로 채움 (원문은 Actions가 .secrets-repo/_secrets 에 받아 둠)
 *  - rehypeSecret: 채운 비공개 블록을 HTML로 만든 뒤 암호화해서 잠금 카드로 바꿈
 *
 * 암호화: 블록마다 무작위 키(CK)로 AES-GCM. CK는 글 키(keys.json, 링크의 #k=)로 한 번,
 * 비밀번호가 있으면 Argon2id(메모리 128MB, 3회)로 만든 키로 한 번 더 감싸 둠.
 * Argon2id는 한 번 계산에 메모리를 많이 써서 GPU로 비밀번호를 대량 대입하기 어려움.
 */
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto as crypto } from 'node:crypto';
import { visit, SKIP } from 'unist-util-visit';
import { toHtml } from 'hast-util-to-html';
import { slug as ghSlug } from 'github-slugger';
import { directive } from 'micromark-extension-directive';
import { directiveFromMarkdown } from 'mdast-util-directive';
import { SECRETS_DIR, PWKEYS_FILE, ARGON, FILEKEYS_FILE } from './secret-config.mjs';
import { CALLOUTS, SECRET_TITLE, DETAILS_TITLE, secretBlocks, isReleased } from './md-blocks.mjs';

const pending = new Map(); // 토큰 -> { title, pw, postId, missing }
let tokenSeq = 0;

function readSecretFile(name) {
  try { return fs.readFileSync(path.join(SECRETS_DIR, name), 'utf8'); } catch { return null; }
}
let keysCache;
function postKey(postId) {
  if (keysCache === undefined) {
    try { keysCache = JSON.parse(readSecretFile('keys.json') || 'null'); } catch { keysCache = null; }
  }
  return keysCache && typeof keysCache[postId] === 'string' ? keysCache[postId] : null;
}

/** src/content/blog/a/B c.md → a/b-c (Astro glob 로더의 id와 같은 규칙) */
function postIdOf(filePath) {
  const rel = filePath.replace(/\\/g, '/').split('src/content/blog/').pop().replace(/\.md$/, '');
  return rel.split('/').map((s) => ghSlug(s)).join('/').replace(/\/index$/, '');
}

/**
 * ::: 컨테이너 문법만 켬 (remark-directive 에서 :name·::name 문법은 뺌).
 * 본문의 "a:b", "10:30", 링크·이메일 자동 링크가 지시문으로 읽히지 않게.
 */
export function remarkContainerDirective() {
  const data = this.data();
  const container = directive().flow[58].find((c) => c.concrete);
  (data.micromarkExtensions || (data.micromarkExtensions = [])).push({ flow: { 58: [container] } });
  (data.fromMarkdownExtensions || (data.fromMarkdownExtensions = [])).push(directiveFromMarkdown());
}

/** 각주: 비공개 블록 안의 각주는 글 끝 각주 목록으로 모이지 않게 블록 안에서 그림 (암호화 범위 안) */
function inlineFootnotes(sub) {
  const defs = [];
  visit(sub, 'footnoteDefinition', (node, index, parent) => {
    defs.push(node);
    parent.children.splice(index, 1);
    return [SKIP, index];
  });
  visit(sub, 'footnoteReference', (node, index, parent) => {
    parent.children[index] = { type: 'footnoteRefText', data: { hName: 'sup' }, children: [{ type: 'text', value: '[' + (node.label || node.identifier) + ']' }] };
  });
  for (const d of defs) {
    const mark = { type: 'text', value: '[' + (d.label || d.identifier) + '] ' };
    const kids = d.children;
    if (kids[0] && kids[0].type === 'paragraph') kids[0].children.unshift(mark);
    else kids.unshift({ type: 'paragraph', children: [mark] });
    sub.children.push({ type: 'footnoteBlock', data: { hName: 'div', hProperties: { className: ['secret-footnote'] } }, children: kids });
  }
}

/** :name, ::name 처럼 컨테이너가 아닌 지시문은 원래 글자로 되돌림 (위 문법 제한으로 보통은 없음) */
function revertInline(tree, src) {
  visit(tree, (node, index, parent) => {
    if (!parent || index === undefined) return;
    if (node.type !== 'textDirective' && node.type !== 'leafDirective') return;
    const s = node.position && src ? src.slice(node.position.start.offset, node.position.end.offset) : ':' + node.name;
    parent.children[index] = node.type === 'leafDirective'
      ? { type: 'paragraph', children: [{ type: 'text', value: s }] }
      : { type: 'text', value: s };
    return SKIP;
  });
}

function labelOf(node) {
  const first = node.children[0];
  if (first && first.data && first.data.directiveLabel) {
    node.children.shift();
    return first.children;
  }
  return null;
}

/** 컨테이너 → HTML 요소 */
function transformContainers(tree, inSecret) {
  visit(tree, 'containerDirective', (node) => {
    if (node.data && node.data.nk) return; // 이미 바꾼 것 (비공개 블록 안에서 먼저 처리됨)
    const name = (node.name || '').toLowerCase();
    if (name === 'details') {
      const label = labelOf(node);
      node.data = { nk: true, hName: 'details', hProperties: { className: ['md-details'] } };
      node.children.unshift({ type: 'paragraph', data: { hName: 'summary' }, children: label || [{ type: 'text', value: DETAILS_TITLE }] });
    } else if (CALLOUTS[name]) {
      const label = labelOf(node);
      node.data = { nk: true, hName: 'div', hProperties: { className: ['callout', 'callout-' + name] } };
      node.children.unshift({ type: 'paragraph', data: { hName: 'p', hProperties: { className: ['callout-title'] } }, children: label || [{ type: 'text', value: CALLOUTS[name] }] });
    } else if (name === 'secret') {
      const label = labelOf(node);
      if (inSecret) {
        // 비공개 블록 안의 비공개 블록은 지원 안 함 (편집기가 저장을 막음). 바깥이 공개일에 풀릴 때 안쪽이 같이 새지 않게 내용은 버림
        node.data = { nk: true, hName: 'p' };
        node.children = [{ type: 'text', value: '(비공개 블록 안의 비공개 블록은 표시하지 않습니다)' }];
      } else {
        // 공개 글에 원문 그대로 들어온 비공개 블록: 내용은 버리고 잠금 카드만 (평문이 사이트에 나가지 않게)
        const title = label ? label.map((c) => c.value || '').join('') : '';
        const token = 's' + ++tokenSeq;
        pending.set(token, { title: title || SECRET_TITLE, missing: true });
        node.data = { nk: true, hName: 'div', hProperties: { 'data-nk-secret': token } };
        node.children = [];
      }
    } else {
      node.data = { nk: true, hName: 'div', hProperties: { className: ['md-' + name] } };
    }
  });
}

export function remarkBlocks() {
  const processor = this;
  return (tree, file) => {
    const src = typeof file.value === 'string' ? file.value : String(file.value || '');
    revertInline(tree, src);

    const filePath = file.path || (file.history && file.history[0]) || '';
    const isPost = /src[\\/]content[\\/]blog[\\/]/.test(filePath);
    let merged; // 비공개 저장소의 원문 (처음 필요할 때 읽음)

    visit(tree, 'html', (node, index, parent) => {
      if (!parent || index === undefined) return;
      const m = /^\s*<!--secret:(\d+)(?: title="([^"]*)")?-->\s*$/.exec(node.value);
      if (!m) return;
      const n = Number(m[1]);
      const postId = isPost ? postIdOf(filePath) : '';
      if (merged === undefined) merged = isPost ? readSecretFile(path.basename(filePath)) : null;
      const block = merged ? secretBlocks(merged)[n - 1] : null;
      const title = ((block && block.label) || m[2] || '').replace(/[`*_~]/g, '').trim() || SECRET_TITLE;
      const token = 's' + ++tokenSeq;
      if (!block) {
        pending.set(token, { title, missing: true });
        parent.children[index] = { type: 'secretBlock', data: { hName: 'div', hProperties: { 'data-nk-secret': token } }, children: [] };
        return SKIP;
      }
      // 목록 안 블록: 여는 줄의 들여쓰기를 걷어 내야 안쪽이 코드 블록(4칸 들여쓰기)으로 읽히지 않음
      const rawInner = merged.slice(block.innerStart, block.innerEnd);
      const ind = /^[ \t]*/.exec(merged.slice(block.start))[0];
      const inner = ind ? rawInner.split('\n').map((l) => (l.startsWith(ind) ? l.slice(ind.length) : l.replace(/^[ \t]+/, ''))).join('\n') : rawInner;
      const sub = processor.parse(inner);
      revertInline(sub, inner);
      transformContainers(sub, true);
      if (isReleased(block.attrs.until)) { // 공개 예정일이 지남: 그냥 본문으로 (비공개 저장소의 그림은 data: 주소로 넣음)
        visit(sub, 'image', (img) => {
          if (/^\/_secret\/.+\.pdf$/i.test(img.url)) { img.url = '/_sr/' + img.url.slice('/_secret/'.length); return; } // PDF는 prepare가 /_sr/ 에 복사해 둠
          const d = secretImageData(img.url);
          if (d) img.url = d;
        });
        parent.children.splice(index, 1, ...sub.children);
        return [SKIP, index + sub.children.length];
      }
      inlineFootnotes(sub);
      pending.set(token, { title, pw: block.attrs.pw || '', postId, fileName: path.basename(filePath), n });
      parent.children[index] = { type: 'secretBlock', data: { hName: 'div', hProperties: { 'data-nk-secret': token } }, children: sub.children };
      return SKIP;
    });

    transformContainers(tree, false);
  };
}

// ---- rehype: 암호화 ----
const b64 = (u8) => Buffer.from(u8).toString('base64');
const b64urlDecode = (s) => new Uint8Array(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));

async function gcm(keyBytes, data) {
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return b64(out);
}
// 비밀번호 키(Argon2id)는 빌드 전에 scripts/secret-prepare.mjs 가 계산해 둔 것을 씀 (없으면 빌드 중단)
let pwKeysCache;
function preparedPwKey(fileName, n, pw) {
  if (pwKeysCache === undefined) {
    try { pwKeysCache = JSON.parse(fs.readFileSync(PWKEYS_FILE, 'utf8')); } catch { pwKeysCache = {}; }
  }
  const k = pwKeysCache[fileName + '#' + n];
  if (!k || k.pw !== pw.normalize('NFC')) throw new Error('비공개 블록 비밀번호 키가 없습니다 (' + fileName + ' #' + n + '). npm run build 로 빌드하세요 (scripts/secret-prepare.mjs).');
  return { salt: Buffer.from(k.salt, 'base64'), key: new Uint8Array(Buffer.from(k.key, 'hex')) };
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif' };
/**
 * 블록 안 PDF 자리(<div class="pdf-embed" data-src="/_secret/…pdf">)를 암호화된 파일 주소와 파일 키로 바꿈.
 * 파일 키는 이 HTML(블록 암호문) 안에만 들어가므로 블록을 연 사람만 PDF를 풀 수 있음.
 */
let fileKeysCache;
function encryptedPdfRefs(html, info) {
  return html.replace(/<div class="pdf-embed" data-src="([^"]+)"/g, (m, src) => {
    const url = src.replace(/&amp;/g, '&');
    if (!/^\/_secret\/.+\.pdf$/i.test(url)) return m;
    if (fileKeysCache === undefined) {
      try { fileKeysCache = JSON.parse(fs.readFileSync(FILEKEYS_FILE, 'utf8')); } catch { fileKeysCache = {}; }
    }
    const k = fileKeysCache[info.fileName + '#' + info.n + '#' + url];
    if (!k) throw new Error('비공개 PDF 키가 없습니다 (' + info.fileName + ' #' + info.n + '). npm run build 로 빌드하세요.');
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return `<div class="pdf-embed" data-sf="${esc(k.url)}" data-fk="${esc(k.fk)}" data-name="${esc(k.name)}"`;
  });
}

/** /_secret/images/... → 파일을 읽어 data: 주소 (없거나 다른 주소면 null) */
function secretImageData(src) {
  if (typeof src !== 'string' || !src.startsWith('/_secret/')) return null;
  try {
    const full = path.resolve(SECRETS_DIR, decodeURI(src.slice('/_secret/'.length)));
    if (!full.startsWith(SECRETS_DIR + path.sep)) return null;
    const ext = path.extname(full).slice(1).toLowerCase();
    return 'data:' + (MIME[ext] || 'application/octet-stream') + ';base64,' + fs.readFileSync(full).toString('base64');
  } catch { return null; }
}

/** 비공개 블록 안의 그림(/_secret/...)은 파일을 읽어 data: 주소로 넣음 (그림도 같이 암호화) */
function inlineImages(nodes) {
  for (const root of nodes) {
    visit(root, 'element', (el) => {
      if (el.tagName !== 'img' || typeof el.properties.src !== 'string') return;
      const d = secretImageData(el.properties.src);
      if (d) el.properties.src = d;
    });
  }
}

const LOCK_SVG = { type: 'element', tagName: 'svg', properties: { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', ariaHidden: 'true' }, children: [
  { type: 'element', tagName: 'rect', properties: { x: 4, y: 11, width: 16, height: 10, rx: 2.5 }, children: [] },
  { type: 'element', tagName: 'path', properties: { d: 'M8 11V7.5a4 4 0 0 1 8 0V11' }, children: [] },
] };
const h = (tagName, className, children, props = {}) => ({ type: 'element', tagName, properties: { className, ...props }, children });
const t = (value) => ({ type: 'text', value });

export function rehypeSecret() {
  return async (tree) => {
    const jobs = [];
    visit(tree, 'element', (el) => {
      const token = el.properties && (el.properties['data-nk-secret'] || el.properties.dataNkSecret);
      if (!token) return;
      jobs.push(el);
      return SKIP;
    });
    for (const el of jobs) {
      const token = el.properties['data-nk-secret'] || el.properties.dataNkSecret;
      const info = pending.get(token) || { title: SECRET_TITLE, missing: true };
      pending.delete(token);
      const props = { className: ['secret-card'] };
      let hasPw = false;
      const key = !info.missing && info.postId ? postKey(info.postId) : null;
      if (!info.missing && (key || info.pw)) {
        inlineImages(el.children);
        const html = encryptedPdfRefs(toHtml(el.children, { allowDangerousHtml: true }), info);
        const ck = crypto.getRandomValues(new Uint8Array(32));
        props.dataCt = await gcm(ck, new TextEncoder().encode(html));
        if (key) props.dataWk = await gcm(b64urlDecode(key), ck);
        if (info.pw) {
          const pk = preparedPwKey(info.fileName, info.n, info.pw);
          props.dataSalt = b64(pk.salt);
          props.dataWpw = await gcm(pk.key, ck);
          props.dataKdf = 'argon2id';
          props.dataM = ARGON.memorySize;
          props.dataT = ARGON.iterations;
          hasPw = true;
        }
      }
      if (info.postId) props.dataPost = info.postId;
      el.tagName = 'div';
      el.properties = props;
      el.children = [
        h('span', ['secret-card-icon'], [LOCK_SVG]),
        h('div', ['secret-card-body'], [
          h('p', ['secret-card-title'], [t(info.title)]),
          h('p', ['secret-card-desc'], [t(hasPw ? '비밀번호를 입력하면 볼 수 있습니다.' : '이 글의 자세한 정리는 작성자만 볼 수 있습니다.')]),
        ]),
        h('button', ['secret-card-open'], [t('열기 →')], { type: 'button' }),
      ];
    }
  };
}
