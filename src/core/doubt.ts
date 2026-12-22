// IRIS 5 writes drafts first and then locks the words. When a late draft of a phrase and its locked words disagree about a "not", a day
// or a number, or about where it stands, one of the two is wrong, and the wrong one can turn the sentence around. Turnlight then asks
// the signer first. Words that are wrong in every draft can't be found this way: only "Ask me first" catches those.
// How often that helped in our real runs is in runs/README.md.

const NOT = /\b(not|no|never|none|nobody|nothing|without|cannot)\b|n['\u2019]t\b/i;
/** Not "one", which is mostly another kind of word. */
const NUMBERS = new Map([
  ..."two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ").map((word, i) => [word, `${i + 2}`] as const),
  ..."thirty forty fifty sixty seventy eighty ninety hundred".split(" ").map((word, i) => [word, `${10 * i + 30}`] as const),
]);
const WHEN = new RegExp(`\\b(\\d+(?:[.:]\\d+)?|${[...NUMBERS.keys()].join("|")}|thousand|today|tomorrow|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day)s?\\b`, "gi");

/** The days and numbers, in order. "Two" and "2" are the same. */
const when = (text: string) =>
  [...text.matchAll(WHEN)].map(([, word]) => word!.toLowerCase()).map((word) => NUMBERS.get(word) ?? word);
const count = (text: string) => text.trim().split(/\s+/).length;
/** Where each "not" stands, counted in words. */
const nots = (text: string) => text.trim().split(/\s+/).flatMap((word, at) => (NOT.test(word) ? [at] : []));

export function disagree(draft: string, final: string): boolean {
  if (!draft.trim()) return false;
  const [before, after] = [nots(draft), nots(final)];
  if (before.length > after.length) return true;
  // A draft that simply hadn't reached the "not" yet is no disagreement.
  if (after.length > before.length) return count(draft) >= count(final) - 1 || whenChanged(draft, final);
  // "Don't pay Sam. Pay Lee." and "Pay Sam. Don't pay Lee."
  return before.some((at, i) => Math.abs(at - after[i]!) > 1) || whenChanged(draft, final);
}

/** A day or number of the draft is gone, or another one stands in its place. More of them after it are only new words. */
function whenChanged(draft: string, final: string): boolean {
  const now = when(final);
  return when(draft).some((word, i) => now[i] !== word);
}

/**
 * The part of a draft that became phrase `i`, found by lining up the words. A draft isn't split where the final phrases are.
 * When a word fits on either side of an edge, the end of a sentence decides. Without one, both phrases get the word: better
 * to ask about two than to miss a "not".
 */
export function partOf(draft: string, phrases: string[], i: number): string {
  const d = draft.trim().split(/\s+/);
  const w = phrases.flatMap((p) => p.trim().split(/\s+/));
  const from = phrases.slice(0, i).reduce((n, p) => n + count(p), 0);
  const [start, end] = [from, from + count(phrases[i]!)].map((edge) => {
    if (edge === 0) return [0];
    if (edge === w.length) return [d.length];
    const [before, after] = [distances(d, w.slice(0, edge)), distances([...d].reverse(), w.slice(edge).reverse())];
    const costs = Array.from({ length: d.length + 1 }, (_, at) => before[at]! + after[d.length - at]!);
    const least = Math.min(...costs);
    const best = costs.flatMap((cost, at) => (cost === least ? [at] : []));
    const ends = best.filter((at) => /[.!?]$/.test(d[at - 1] ?? ""));
    return ends.length ? ends : best;
  }) as [number[], number[]];
  return d.slice(start[0], end.at(-1)).join(" ");
}

/** For every length n: how many words differ between the first n of `a` and all of `b`. */
function distances(a: string[], b: string[]): number[] {
  const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  const [x, y] = [a.map(plain), b.map(plain)];
  let row = Array.from({ length: x.length + 1 }, (_, n) => n);
  for (const word of y) {
    const next = [row[0]! + 1];
    for (let n = 1; n <= x.length; n++) next.push(Math.min(row[n]! + 1, next[n - 1]! + 1, row[n - 1]! + (x[n - 1] === word ? 0 : 1)));
    row = next;
  }
  return row;
}
