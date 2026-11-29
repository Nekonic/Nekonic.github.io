/**
 * 글 화면의 비공개 블록 (잠금 카드) 열기
 *  - 링크에 #k=<글 키>가 있으면 바로 풂
 *  - 비밀번호 블록은 '열기'를 누르면 입력칸
 *  - 작성자(토큰 있는 브라우저)는 비공개 저장소의 keys.json으로 풂
 * 암호 형식은 src/lib/secret-build.mjs 참고.
 */
import { enhanceArticle } from './enhance-article';
import { getPat, PRIVATE_REPO } from './private-posts';

const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function openGcm(keyBytes: Uint8Array, packed: string): Promise<Uint8Array> {
  const data = fromB64(packed);
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12)));
}

/** 비밀번호 → 키 (Argon2id, 설정은 카드에 적힌 값). 라이브러리는 비밀번호를 넣을 때만 불러옴 */
async function pwBytes(pw: string, card: HTMLElement) {
  const { argon2id } = await import('hash-wasm');
  return argon2id({
    password: pw.normalize('NFC'), salt: fromB64(card.dataset.salt!), parallelism: 1, // 한글 등 다국어 가능 (NFC로 맞춤)
    iterations: Number(card.dataset.t) || 3, memorySize: Number(card.dataset.m) || 131072,
    hashLength: 32, outputType: 'binary',
  });
}

/** 링크의 키: 머리 스크립트(BaseLayout)가 주소에서 빼서 이 탭의 sessionStorage에 옮겨 둠 */
function linkKey(): string | null {
  const m = /(?:^#|[#&])k=([A-Za-z0-9_-]{20,})/.exec(location.hash);
  if (m) return m[1];
  try { return sessionStorage.getItem('nk-secret-key:' + location.pathname); } catch { return null; }
}

let ownerKeys: Promise<Record<string, string> | null> | null = null;
function loadOwnerKeys() {
  const pat = getPat();
  if (!pat) return Promise.resolve(null);
  ownerKeys ??= fetch(`https://api.github.com/repos/${PRIVATE_REPO}/contents/_secrets/keys.json`, {
    headers: { Authorization: `Bearer ${pat}`, Accept: 'application/vnd.github.raw' },
  }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return ownerKeys;
}

function setDesc(card: HTMLElement, text: string, error = false) {
  const desc = card.querySelector<HTMLElement>('.secret-card-desc');
  if (!desc) return;
  desc.textContent = text;
  desc.classList.toggle('secret-card-error', error);
}

async function reveal(card: HTMLElement, ck: Uint8Array) {
  const html = new TextDecoder().decode(await openGcm(ck, card.dataset.ct!));
  const title = card.querySelector('.secret-card-title')?.textContent || '';
  const box = document.createElement('section');
  box.className = 'secret-open';
  const head = document.createElement('div');
  head.className = 'secret-open-head';
  // 열린 자물쇠 · Private · 블록 제목
  head.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 7.5-1.9"/></svg><span>Private</span><span class="secret-head-dot">·</span>';
  const t = document.createElement('span');
  t.className = 'secret-head-title';
  t.textContent = title;
  head.append(t);
  const body = document.createElement('div');
  body.className = 'secret-open-body';
  body.innerHTML = html;
  box.append(head, body);
  await openPdfs(body);
  card.replaceWith(box);
  enhanceArticle(body);
}

/** 블록 안의 암호화된 PDF(data-sf: 파일 주소, data-fk: 파일 키)를 받아 풀고 뷰어가 쓸 blob 주소로 */
async function openPdfs(root: HTMLElement) {
  await Promise.all(Array.from(root.querySelectorAll<HTMLElement>('.pdf-embed[data-sf]')).map(async (el) => {
    try {
      const res = await fetch(el.dataset.sf!);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = new Uint8Array(await res.arrayBuffer());
      const key = await crypto.subtle.importKey('raw', fromB64(el.dataset.fk!), 'AES-GCM', false, ['decrypt']);
      const pdf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12));
      el.dataset.src = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    } catch {
      el.textContent = 'PDF를 불러오지 못했습니다.';
      el.className = 'pdf-frame-msg';
    }
    delete el.dataset.fk;
  }));
}

async function tryKey(card: HTMLElement, key: string) {
  if (!card.dataset.ct || !card.dataset.wk) return false;
  try {
    await reveal(card, await openGcm(fromB64(key), card.dataset.wk));
    return true;
  } catch {
    return false;
  }
}

function showPwForm(card: HTMLElement) {
  if (card.querySelector('form')) return card.querySelector('input')?.focus();
  const form = document.createElement('form');
  form.className = 'secret-card-form';
  const input = document.createElement('input');
  input.type = 'password';
  input.placeholder = '비밀번호 (플래그)';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', '비밀번호');
  const ok = document.createElement('button');
  ok.type = 'submit';
  ok.textContent = '확인';
  form.append(input, ok);
  card.querySelector('.secret-card-body')!.append(form);
  input.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!input.value) return;
    ok.disabled = true;
    ok.textContent = '확인 중...';
    try {
      const pw = input.value;
      const kk = await pwBytes(pw, card);
      await reveal(card, await openGcm(kk, card.dataset.wpw!));
      unlockOthers(pw);
    } catch {
      setDesc(card, '비밀번호가 맞지 않습니다.', true);
      ok.disabled = false;
      ok.textContent = '확인';
      input.select();
    }
  });
}

/**
 * 한 블록을 비밀번호로 열면 같은 글의 다른 비밀번호 블록에도 그 비밀번호를 대 봄
 * (사진마다 원본 블록이 있는 글에서 매번 입력하지 않게). 블록마다 솔트가 달라 Argon2id를 하나씩 계산하므로 차례로 돌림.
 * 비밀번호는 다 대 볼 때까지만 메모리에 두고 저장하지 않음. 맞지 않는 블록은 잠긴 채로 둠.
 */
const pendingPws: string[] = [];
let unlocking = false;
async function unlockOthers(pw: string) {
  // 도는 중에 다른 비밀번호로 연 블록이 생기면 그 비밀번호도 차례에 넣음 (같은 것은 한 번만)
  if (!pendingPws.includes(pw)) pendingPws.push(pw);
  if (unlocking) return;
  unlocking = true;
  try {
    while (pendingPws.length) {
      const cur = pendingPws[0];
      for (const card of Array.from(document.querySelectorAll<HTMLElement>('.secret-card[data-wpw]'))) {
        if (!card.isConnected) continue;
        const prev = card.querySelector('.secret-card-desc')?.textContent || '';
        setDesc(card, '같은 비밀번호로 여는 중...');
        try {
          await reveal(card, await openGcm(await pwBytes(cur, card), card.dataset.wpw!));
        } catch {
          setDesc(card, prev);
        }
      }
      pendingPws.shift();
    }
  } finally {
    pendingPws.length = 0;
    unlocking = false;
  }
}

async function onOpen(card: HTMLElement) {
  const btn = card.querySelector<HTMLButtonElement>('.secret-card-open')!;
  // 작성자: 토큰으로 글 키를 가져와 바로 풂
  if (card.dataset.wk && card.dataset.post && getPat()) {
    btn.disabled = true;
    const keys = await loadOwnerKeys();
    btn.disabled = false;
    const key = keys && keys[card.dataset.post];
    if (key && (await tryKey(card, key))) return;
  }
  if (card.dataset.wpw) return showPwForm(card);
  setDesc(card, card.dataset.ct ? '작성자나 링크를 받은 사람만 볼 수 있습니다.' : '작성자만 볼 수 있습니다.');
}

export function initSecretBlocks(root: ParentNode = document) {
  const cards = Array.from(root.querySelectorAll<HTMLElement>('.secret-card'));
  if (!cards.length) return;
  const key = linkKey();
  cards.forEach(async (card) => {
    card.querySelector('.secret-card-open')?.addEventListener('click', () => onOpen(card));
    if (key && !(await tryKey(card, key)) && card.dataset.wk) setDesc(card, '링크의 키가 맞지 않습니다.', true);
  });
}
