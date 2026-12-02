/**
 * 파일명(id)에서 날짜를 추출합니다.
 * 예: "2024-10-14-Reverse_Proxy" -> Date("2024-10-14")
 */
export function getDateFromId(id: string, frontmatterDate?: Date): Date {
  if (frontmatterDate) return frontmatterDate;
  
  const match = id.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    return new Date(parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3]));
  }
  return new Date();
}

/**
 * 날짜를 한국어 형식으로 포맷합니다.
 */
export function formatDate(date: Date): string {
  return date.toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** 트윗 첨부가 영상인지 (확장자로 판단) */
export function isVideo(src: string) {
  return /\.(mp4|webm|mov|m4v|ogv)$/i.test(src);
}

/** 트위터 글 상세와 같은 형식: "오후 7:13 · 2026년 10월 1일" (한국 시간) */
export function formatTweetTime(date: Date): string {
  const tz = { timeZone: 'Asia/Seoul' } as const;
  const time = date.toLocaleTimeString('ko-KR', { ...tz, hour: 'numeric', minute: '2-digit', hour12: true });
  const day = date.toLocaleDateString('ko-KR', { ...tz, year: 'numeric', month: 'long', day: 'numeric' });
  return `${time} · ${day}`;
}

/**
 * HSPACE Knights Frontier(HSKF) 전용 분류. 기존 카테고리와 섞이지 않게 [HSKF] 를 붙이고,
 * 해당하는 글의 첫 번째 카테고리로 씁니다. 목록·고르기에서 맨 앞에 둡니다.
 */
export const HSKF_PREFIX = '[HSKF]';
export const HSKF_CATEGORIES = ['개발', 'CTF/Wargame', 'Bug_Bounty', '블로그/기술문서', '논문/컨퍼런스', '공모전/자격증'].map((c) => HSKF_PREFIX + c);
export const HSKF_SET = new Set(HSKF_CATEGORIES);
/** 바로찾기 아이콘 (Icon.astro 이름, HSKF_CATEGORIES 순서) */
export const HSKF_ICONS = ['code', 'flag', 'bug', 'doc', 'book', 'award'];

/** 바로찾기 버튼에 보일 이름 ([HSKF]Bug_Bounty → Bug Bounty) */
export function hskfLabel(name: string) {
  return name.slice(HSKF_PREFIX.length).replace(/_/g, ' ');
}

/**
 * categories/tags 문자열 또는 배열을 배열로 통일합니다.
 * 문자열은 쉼표로 나눕니다 ("Incident Report, Security" → 2개). 이름 안의 공백은 그대로 둡니다.
 */
export function toArray(value?: string | string[]): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * 카테고리별 색상 (JetBrains 프로젝트 아이콘 스타일).
 * 같은 이름은 항상 같은 색이 나오도록 이름을 해시합니다.
 * chipBg·chipText는 CSS light-dark()로 테마마다 다름: 어두운 테마는 섬 바탕(#181a1c)에 tile 18%,
 * 밝은 테마는 흰 바탕에 tile 14% 바탕 + tile을 어둡게 한 글자.
 * CTF는 링크 파랑과 겹치지 않게 청록, 노랑은 흰 바탕 대비 3:1 넘게 조금 어둡게.
 */
const theme = (tile: string, darkBg: string, darkText: string) => ({
  tile,
  chipBg: `light-dark(color-mix(in srgb, ${tile} 14%, #fff), ${darkBg})`,
  chipText: `light-dark(color-mix(in srgb, ${tile} 66%, #000), ${darkText})`,
});
const CATEGORY_PALETTE = [
  theme('#d0703f', '#392922', '#f0a77e'),
  theme('#1697bd', '#183039', '#7acae9'),
  theme('#c9567a', '#38252d', '#f09ab4'),
  theme('#8a6ad8', '#2d283e', '#c2adf5'),
  theme('#28a16d', '#1b322b', '#7fd2aa'),
  theme('#a8861f', '#332e1d', '#d7bb70'),
];

/** 화면에 보일 이름: HSKF 분류는 접두어를 떼고 보여줍니다 */
export function catLabel(name: string) {
  return HSKF_SET.has(name) ? hskfLabel(name) : name;
}

/** 아이콘과 대표 색에 쓸 주제 카테고리: HSKF가 아닌 첫 카테고리 */
export function topicCat(cats: string[]) {
  return cats.find((c) => !HSKF_SET.has(c)) ?? cats[0];
}

/** 화면 표시 순서: HSKF 분류 먼저, 주제 카테고리는 뒤로 */
export function displayCats(cats: string[]) {
  return [...cats.filter((c) => HSKF_SET.has(c)), ...cats.filter((c) => !HSKF_SET.has(c))];
}

export function categoryStyle(name?: string) {
  if (!name) return { tile: '#4e5157', chipBg: 'rgb(var(--rgb-secondary))', chipText: 'rgb(var(--rgb-fg-2))' };
  // HSKF 6개는 서로 다른 색
  const hskf = HSKF_CATEGORIES.indexOf(name);
  if (hskf !== -1) return CATEGORY_PALETTE[hskf % CATEGORY_PALETTE.length];
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return CATEGORY_PALETTE[h % CATEGORY_PALETTE.length];
}

/**
 * 카테고리 이니셜 ("Incident Report" -> "IR", "Linux" -> "LI").
 */
export function initials(name?: string): string {
  if (!name) return '··';
  name = name.replace(/^\[HSKF\]/, ''); // HSKF 분류는 앞의 [HSKF]를 빼고 ("논문/컨퍼런스" -> "논컨")
  const words = name.split(/[\s_/-]+/).filter(Boolean);
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

/**
 * YYYY-MM-DD
 */
export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * 읽는 데 걸리는 시간 (분). 한글 기준 분당 약 500자.
 */
export function readingMinutes(body = ''): number {
  const prose = body
    .replace(/```[\s\S]*?```/g, '')
    .replace(/<details[\s\S]*?<\/details>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, '');
  return Math.max(1, Math.round(prose.length / 500));
}
