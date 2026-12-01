import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import react from '@astrojs/react';
import remarkImageAlign from './src/lib/remark-image-align.mjs';
import remarkCodeExtras from './src/lib/remark-code-extras.mjs';
import remarkPdfEmbed from './src/lib/remark-pdf-embed.mjs';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import { remarkContainerDirective, remarkBlocks, rehypeSecret } from './src/lib/secret-build.mjs';
import rehypeKatex from 'rehype-katex';
import jetbrainsDark from './src/lib/shiki-jetbrains-dark.json' with { type: 'json' };
import jetbrainsLight from './src/lib/shiki-jetbrains-light.json' with { type: 'json' };

export default defineConfig({
  site: 'https://nekonic.github.io',
  output: 'static',
  integrations: [tailwind(), react()],
  markdown: {
    // 물결표 하나(~)는 취소선으로 안 씀. "10:00~17:00 ... 1~2" 같은 범위 표기가 취소선으로 깨지는 것 방지 (~~만 취소선)
    gfm: false,
    // :::details·:::note·:::secret 블록 (src/lib/md-blocks.mjs)
    remarkPlugins: [[remarkGfm, { singleTilde: false }], remarkContainerDirective, remarkBlocks, remarkImageAlign, remarkCodeExtras, remarkPdfEmbed, remarkMath],
    rehypePlugins: [rehypeKatex, rehypeSecret], // $...$ 수식, 비공개 블록 암호화 (수식·코드 색까지 넣은 뒤)
    // 코드 색: 어두운 테마는 JetBrains Dark, 밝은 테마는 JetBrains Light (global.css가 --shiki-light로 바꿈)
    shikiConfig: {
      themes: { dark: jetbrainsDark, light: jetbrainsLight },
      defaultColor: 'dark',
    },
  },
});
