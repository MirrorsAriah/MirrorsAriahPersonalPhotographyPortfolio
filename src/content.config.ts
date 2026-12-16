import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Treat empty CMS string values as omitted optional URLs.
const optionalUrl = z
  .union([z.url(), z.literal('')])
  .optional()
  .transform((value) => (value ? value : undefined));

const exifSchema = z
  .object({
    camera: z.string().optional(),
    lens: z.string().optional(),
    filmStock: z.string().optional(),
    format: z.string().optional(),
    focalLength: z.string().optional(),
    aperture: z.string().optional(),
    shutter: z.string().optional(),
    iso: z.union([z.number(), z.string()]).optional(),
  })
  .optional();

const photoMetaSchema = z.object({
  src: z.string().optional(),
  caption: z.string().optional(),
  roll: z.string().optional(),
  location: z.string().optional(),
  date: z.string().optional(),
  exif: exifSchema,
});

// Astro 7 Content Layer API: each collection declares a `loader`.
// Authors add Markdown/MDX files under the `base` directories below.
const works = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/works' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      description: z.string().default(''),
      tech: z.array(z.string()).default([]),
      link: optionalUrl,
      repo: optionalUrl,
      thumbnail: image().optional(),
      gallery: z.array(image()).default([]),
      location: z.string().optional(),
      exif: exifSchema,
      photoMeta: z.array(photoMetaSchema).default([]),
      order: z.number().optional(),
      publishDate: z.coerce.date(),
    }),
});

const blog = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/blog' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      publishDate: z.coerce.date(),
      tags: z.array(z.string()).default([]),
      description: z.string().default(''),
      draft: z.boolean().default(false),
      heroImage: image().optional(),
    }),
});

export const collections = { works, blog };
