/**
 * marked 확장: :::details / :::note·tip·warning·danger / :::secret 블록 (편집기 미리보기, 비밀글 화면)
 * 글 화면(빌드)은 src/lib/secret-build.mjs 가 같은 모양의 HTML을 만듦.
 */
import { scanBlocks, CALLOUTS, SECRET_TITLE, DETAILS_TITLE } from './md-blocks.mjs';

const LOCK_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/></svg>';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** opts.secret: 'preview' (편집기: 내용을 보여 주며 비공개 표시) | 'plain' (비밀글 화면: 그냥 내용) */
export function containerExtension(opts = {}) {
  return {
    name: 'nkContainer',
    level: 'block',
    start(src) {
      const m = /(^|\n)[ \t]*:{3,}[a-zA-Z]/.exec(src);
      return m ? m.index + m[1].length : undefined;
    },
    tokenizer(src) {
      if (!/^[ \t]*:{3,}[a-zA-Z]/.test(src)) return;
      const b = scanBlocks(src)[0];
      if (!b || b.start !== 0) return;
      let end = b.end;
      if (src[end] === '\n') end++;
      const label = b.label && b.label.trim() ? b.label.trim() : '';
      // 라벨 안 마크다운(`코드`, **굵게**)도 글 화면처럼 그림
      const token = { type: 'nkContainer', raw: src.slice(0, end), name: b.name, label, labelTokens: label ? this.lexer.inlineTokens(label) : null, attrs: b.attrs, tokens: [] };
      this.lexer.blockTokens(src.slice(b.innerStart, b.innerEnd), token.tokens);
      return token;
    },
    renderer(t) {
      const body = this.parser.parse(t.tokens);
      const label = t.label;
      const labelHtml = (fallback) => (t.labelTokens ? this.parser.parseInline(t.labelTokens) : esc(fallback));
      if (t.name === 'details') {
        return '<details class="md-details"><summary>' + labelHtml(DETAILS_TITLE) + '</summary>' + body + '</details>\n';
      }
      if (CALLOUTS[t.name]) {
        return '<div class="callout callout-' + t.name + '"><p class="callout-title">' + labelHtml(CALLOUTS[t.name]) + '</p>' + body + '</div>\n';
      }
      if (t.name === 'secret') {
        if (opts.secret === 'plain') return '<div>' + body + '</div>\n';
        const notes = [];
        if (t.attrs.pw) notes.push('비밀번호');
        if (t.attrs.until) notes.push(esc(t.attrs.until) + ' 공개');
        // 글 화면에서 연 모양과 같게 (PRIVATE 머리표) + 오른쪽에 설정
        return '<div class="secret-preview"><div class="secret-preview-head">' + LOCK_SVG + '<span>Private</span><span class="secret-head-dot">·</span><span class="secret-head-title">' + esc(label || SECRET_TITLE) + '</span>'
          + (notes.length ? '<span class="secret-note">' + notes.join(' · ') + '</span>' : '') + '</div>' + body + '</div>\n';
      }
      return '<div class="md-' + esc(t.name) + '">' + body + '</div>\n';
    },
  };
}

/**
 * marked의 취소선을 ~~ 두 개일 때만 적용 (블로그 빌드의 remark-gfm singleTilde:false 와 맞춤).
 * 물결표 하나는 "10:00~17:00" 같은 범위 표기라서 취소선으로 바꾸지 않는다.
 * undefined를 돌려줘야 marked가 기본(물결표 하나 허용) 처리로 넘어가지 않음.
 */
export const doubleTildeDel = {
  tokenizer: {
    del(src) {
      const m = /^~~(?=[^\s~])([\s\S]*?[^\s~])~~(?=[^~]|$)/.exec(src);
      if (m) return { type: 'del', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) };
      return undefined;
    },
  },
};
