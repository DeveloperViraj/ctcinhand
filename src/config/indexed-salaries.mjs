/**
 * The salary pages offered to Google, in lakh a year. The rest stay on the site for readers (the
 * index and "nearby salaries" link them) but carry noindex and stay out of the sitemap.
 *
 * Google crawled all of them and kept three: dozens of near-identical pages are more than a young
 * domain can carry. Shared by the page template and astro.config.mjs, so the two cannot disagree.
 */
export const INDEXED_SALARIES = [4, 5, 6, 7, 8, 10, 12, 12.5, 15, 18, 20, 25, 30, 50];
