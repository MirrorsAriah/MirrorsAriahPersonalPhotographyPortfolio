import { toString } from 'mdast-util-to-string';
import getReadingTime from 'reading-time';

const CJK_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g;

// Injects `minutesRead` — a *number* — into every Markdown/MDX entry's
// frontmatter, exposed at render time via `remarkPluginFrontmatter`.
//
// Counts CJK characters (~350 chars/min) separately from non-CJK words
// (~200 words/min) so Chinese essays report realistic reading times.
export function remarkReadingTime() {
  return (tree, { data }) => {
    const textOnPage = toString(tree);
    const cjkMatches = textOnPage.match(CJK_REGEX);
    const cjkCount = cjkMatches ? cjkMatches.length : 0;
    const nonCjkText = textOnPage.replace(CJK_REGEX, ' ');
    const { minutes: nonCjkMinutes } = getReadingTime(nonCjkText, { wordsPerMinute: 200 });
    const totalMinutes = cjkCount / 350 + nonCjkMinutes;
    data.astro.frontmatter.minutesRead = Math.max(1, Math.ceil(totalMinutes));
  };
}
