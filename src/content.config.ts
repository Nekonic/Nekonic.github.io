import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const blog = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/blog" }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date().optional(),
    categories: z.union([z.string(), z.array(z.string())]).optional(),
    tags: z.union([z.string(), z.array(z.string())]).optional(),
    layout: z.string().optional(),
    // 연재 글 묶음 이름. 같은 이름끼리 글 목록에서 한 줄로 접히고, 글 위에 차례가 붙음 (순서는 날짜순)
    series: z.string().optional()
  })
});

const tweets = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/tweets" }),
  schema: z.object({
    title: z.string().optional(),
    date: z.coerce.date().optional(),
    layout: z.string().optional(),
    media: z.array(z.string()).optional()
  })
});

export const collections = { blog, tweets };
