/**
 * 본문 블록 문법 (편집기·글 화면이 같이 씀)
 *
 *   :::details[펼칠 제목]        접기
 *   :::note[제목] / tip / warning / danger   알림 상자
 *   :::secret[제목]{pw="..." until=2026-12-31}   비공개 블록
 *   ...
 *   :::
 *
 * 비공개 블록은 저장할 때 원문이 비공개 저장소로 가고, 공개 글에는 아래 표시만 남는다.
 *   <!--secret:1 title="제목"-->
 */

export const CALLOUTS = { note: '참고', tip: '팁', warning: '주의', danger: '위험' };
export const SECRET_TITLE = '비공개 정리';
export const DETAILS_TITLE = '자세히';

// 라벨 안 대괄호 한 겹까지 허용 ([arr[0] 정리])
const OPEN_RE = /^(\s*)(:{3,})([a-zA-Z][\w-]*)(?:\[((?:[^\[\]\n]|\[[^\[\]\n]*\])*)\])?(?:\{(.*)\})?\s*$/;
// 코드 블록 울타리 (목록·인용 안 포함). ```foo``` 처럼 같은 줄에 ` 가 더 있으면 인라인 코드라 울타리가 아님 (CommonMark)
const FENCE_RE = /^(?:\s*(?:>|[-*+]|\d{1,9}[.)])\s*)*\s*(`{3,}|~{3,})(.*)$/;
export const PLACEHOLDER_RE = /<!--secret:(\d+)(?: title="([^"]*)")?-->/g;
const PLACEHOLDER_LINE_RE = /^[ \t]*<!--secret:(\d+)(?: title="[^"]*")?-->[ \t]*$/;

/** {pw="a b" until=2026-12-31 flag} → { pw: 'a b', until: '2026-12-31', flag: '' } */
export function parseAttrs(str) {
  const out = {};
  if (!str) return out;
  const re = /([a-zA-Z][\w-]*)(?:=(?:"([^"]*)"|'([^']*)'|([^\s"'}]+)))?/g;
  let m;
  while ((m = re.exec(str))) out[m[1]] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}

/**
 * 컨테이너 블록 찾기 (코드 블록 안은 건너뜀). 중첩도 셈.
 * 반환: [{ name, label, attrs, start, end, innerStart, innerEnd, depth }] (문자 위치, 여는 줄 순서)
 * 닫히지 않은 블록은 글 끝까지로 봄.
 */
export function scanBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  const stack = [];
  let pos = 0, fence = null;
  for (const line of lines) {
    const lineEnd = pos + line.length;
    const f = FENCE_RE.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null;
    } else if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = f[1];
    } else {
      const m = OPEN_RE.exec(line);
      if (m) {
        const b = { name: m[3].toLowerCase(), label: m[4] ?? null, attrs: parseAttrs(m[5]), colons: m[2].length, start: pos, innerStart: Math.min(lineEnd + 1, text.length), depth: stack.length };
        blocks.push(b);
        stack.push(b);
      } else if (/^\s*:{3,}\s*$/.test(line) && stack.length) {
        const n = line.trim().length;
        // remark(micromark)와 같은 규칙: 콜론 수가 이 줄 이하인 가장 바깥 블록까지 한꺼번에 닫힘
        // (그래서 블록 안에 블록을 넣으려면 바깥 울타리가 더 길어야 함: ::::secret … :::note … ::: … ::::)
        for (let i = 0; i < stack.length; i++) {
          if (n >= stack[i].colons) {
            const closed = stack.splice(i);
            closed.forEach((b) => { b.innerEnd = pos; b.end = lineEnd; });
            break;
          }
        }
      }
    }
    pos = lineEnd + 1;
  }
  stack.forEach((b) => { b.innerEnd = text.length; b.end = text.length; });
  return blocks;
}

/** 비공개 블록만 (여는 순서) */
export function secretBlocks(text) {
  return scanBlocks(text).filter((b) => b.name === 'secret');
}

function escAttr(s) {
  return String(s).replace(/"/g, '”').replace(/--/g, '—').replace(/[\r\n]+/g, ' ');
}

/**
 * 공개 저장소에 올릴 글: 비공개 블록을 표시 한 줄로 바꿈.
 * 블록 안의 비공개 블록은 바깥 블록과 함께 빠짐.
 */
export function toPublic(text) {
  const blocks = secretBlocks(text);
  let out = '', last = 0, n = 0;
  for (const b of blocks) {
    n++;
    if (b.start < last) continue; // 바깥 비공개 블록에 들어 있음
    const title = b.label && b.label.trim() ? b.label.trim() : '';
    const mark = '<!--secret:' + n + (title ? ' title="' + escAttr(title) + '"' : '') + '-->';
    let before = text.slice(last, b.start);
    const indent = /^[ \t]*/.exec(text.slice(b.start))[0];
    if (indent) { // 목록 항목 안 (들여쓴 블록): 들여쓰기를 지켜야 목록이 끊기지 않음
      out += before + indent + mark;
    } else {
      if (before && !/\n\n$/.test(before) && !/^\s*$/.test(before)) before = before.replace(/\n?$/, '\n\n');
      out += before + mark;
    }
    last = b.end;
    if (!indent && text.slice(last, last + 1) === '\n' && text.slice(last + 1, last + 2) !== '\n') out += '\n';
  }
  return { text: out + text.slice(last), count: n };
}

/**
 * 편집기에 열 글: 공개 글의 표시(<!--secret:N-->)를 비공개 저장소 원문의 N번째 비공개 블록으로 채움.
 * 블록 밖 내용은 공개 글 쪽을 씀 (다른 곳에서 공개 글만 고쳤어도 그 내용이 남게).
 * 반환: { text, missing } — missing: 원문에서 못 찾은 표시 번호들
 */
export function fromPublic(publicText, privateText) {
  const blocks = secretBlocks(privateText);
  const missing = [];
  let fence = null;
  const text = publicText.split('\n').map((line) => {
    const f = FENCE_RE.exec(line);
    if (fence) { // 코드 블록 안의 표시 글자는 예시이므로 그대로
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null;
      return line;
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) { fence = f[1]; return line; }
    const m = PLACEHOLDER_LINE_RE.exec(line);
    if (!m) return line;
    const b = blocks[Number(m[1]) - 1];
    if (!b) { missing.push(Number(m[1])); return line; }
    return privateText.slice(b.start, b.end); // 들여쓰기 포함 그대로 (목록 안 블록)
  }).join('\n');
  return { text, missing };
}

/** 공개 글의 비공개 블록 표시 번호들 (코드 블록 밖, 한 줄 전체가 표시인 것만) */
export function placeholderNumbers(publicText) {
  const out = [];
  let fence = null;
  for (const line of publicText.split('\n')) {
    const f = FENCE_RE.exec(line);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null; continue; }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) { fence = f[1]; continue; }
    const m = PLACEHOLDER_LINE_RE.exec(line);
    if (m) out.push(Number(m[1]));
  }
  return out;
}

/** 공개 글에 비공개 블록 표시가 있는지 (코드 블록 밖, 한 줄 전체가 표시인 것만) */
export function hasPlaceholder(text) {
  return placeholderNumbers(text).length > 0;
}

/** 공개 예정일이 지났는지 (YYYY-MM-DD, 한국 시간 자정 기준) */
export function isReleased(until, now = Date.now()) {
  if (!until || !/^\d{4}-\d{2}-\d{2}$/.test(until)) return false;
  return now >= Date.parse(until + 'T00:00:00+09:00');
}
