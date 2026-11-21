/**
 * The named author shown on explainer pages and in structured data.
 *
 * Leave AUTHOR as null until real details exist. While it is null the site credits the
 * organisation, builds no author page and emits no Person markup: a made-up author on a finance
 * site is worse for search than none, and Google's raters are trained to check.
 *
 * To switch it on, fill in the object below with true details only. Every claim in `bio` and
 * `credentials` should be something a reader could verify. The author page is built at
 * /authors/<slug>, bylines appear on every explainer and salary page, and the Article markup names
 * the person.
 */

export interface Author {
  /** As it should appear in bylines, e.g. "Priya Sharma". */
  name: string;
  /** URL segment for the profile page, e.g. "priya-sharma". */
  slug: string;
  /** One honest line, e.g. "Software engineer; builds and maintains the site". */
  role: string;
  /** Short job title for structured data. Defaults to `role`. */
  jobTitle?: string;
  /** Where the author studied, for schema.org alumniOf. */
  alumniOf?: string;
  /** Two to four short paragraphs: background, why you built this, how you keep it accurate. */
  bio: string[];
  /** Verifiable qualifications or experience, if any. Leave empty rather than stretch. */
  credentials?: string[];
  /** Topics for schema.org knowsAbout. */
  knowsAbout?: string[];
  /** Public profiles that confirm who you are (LinkedIn, GitHub, X), for schema.org sameAs. */
  sameAs?: string[];
  /** Path under /public to a square photo, e.g. "/authors/priya-sharma.jpg". Optional. */
  image?: string;
}

// Only what the owner agreed to publish: first name, role and GitHub. No employer, college,
// LinkedIn, photo or contact details.
export const AUTHOR: Author | null = {
  name: 'Viraj',
  slug: 'viraj',
  role: 'Software developer; builds and maintains the site',
  jobTitle: 'Software developer',
  bio: [
    `I'm a software developer in India. I built this site to show, line by line, how a CTC turns into the salary that reaches your bank account each month.`,
    'I wrote the calculation engine and the guides with the help of AI coding tools, and I re-check the statutory rates against their official sources whenever the rules change.',
    'The source code is public on GitHub, so anyone can see exactly how a number is worked out.',
  ],
  knowsAbout: [
    'Salary structure in India',
    'Income tax in India',
    'Employees’ Provident Fund',
    'Professional tax',
  ],
  sameAs: ['https://github.com/DeveloperViraj'],
};
