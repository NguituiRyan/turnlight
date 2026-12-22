// IRIS 5 writes drafts first and then locks the words. When the last draft and the locked words disagree about a "not", a day
// or a number, one of the two is wrong, and the wrong one can turn the sentence around. Turnlight then asks the signer first.
// How often that helped in our real runs is in runs/README.md.

const NOT = /\b(not|no|never|none|nobody|nothing|without|cannot)\b|n['\u2019]t\b/i;
const WHEN =
  /\b(\d+(?:[.:]\d+)?|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|today|tomorrow|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day)s?\b/gi;

const when = (text: string) => [...text.matchAll(WHEN)].map((m) => m[1]!.toLowerCase());
const count = (text: string) => text.trim().split(/\s+/).length;

export function disagree(draft: string, final: string): boolean {
  if (!draft.trim()) return false;
  const [before, after] = [NOT.test(draft), NOT.test(final)];
  if (before && !after) return true;
  // A draft that simply hadn't reached the "not" yet is no disagreement.
  if (after && !before && count(draft) >= count(final) - 1) return true;
  const [a, b] = [when(draft), when(final)];
  return a.some((x) => !b.includes(x)) && b.some((x) => !a.includes(x));
}
