import { LogNum } from "../lib/logNum.js";
import type { Wordlist } from "../lib/wordlist.js";
import type { Feeder } from "../parse.js";
import * as T from "../templating/index.js";
import type { Linker, PartialLink } from "./index.js";

/** Phrase words are mostly common; see ZIPF_TIERS in features. */
const MIN_ZIPF = 3;

/** Probability a common word has each length. */
function wordLengthProbs(wordlist: Wordlist): number[] {
  const counts: number[] = [];
  let total = 0;
  wordlist.reduce(null, (_, slug, zipf) => {
    if (zipf >= MIN_ZIPF) {
      counts[slug.length] = (counts[slug.length] ?? 0) + 1;
      total++;
    }
    return null;
  });
  return Array.from(
    { length: counts.length },
    (_, i) => (counts[i] ?? 0) / Math.max(total, 1),
  );
}

/**
 * Probability that a phrase's words have total length `total`, treating words
 * as independent with lengths drawn from `probs`.
 */
function probTotal(probs: number[], words: number, total: number): number {
  // compositions[l] = P(the words so far have total length l):
  let compositions = [1];
  for (let i = 0; i < words; i++) {
    const next: number[] = [];
    compositions.forEach((p, l) => {
      probs.forEach((q, k) => {
        if (l + k <= total) {
          next[l + k] = (next[l + k] ?? 0) + p * q;
        }
      });
    });
    compositions = Array.from({ length: next.length }, (_, l) => next[l] ?? 0);
  }
  return compositions[total] ?? 0;
}

/**
 * Probability that a phrase's word lengths are some ordering of `lengths`,
 * given its word count and total length.
 */
function probLengths(probs: number[], lengths: number[]): number {
  const total = lengths.reduce((a, b) => a + b, 0);
  const denominator = probTotal(probs, lengths.length, total);
  if (denominator === 0) {
    return 0;
  }
  // Number of distinct orderings of the multiset:
  let orderings = factorial(lengths.length);
  const counts = new Map<number, number>();
  for (const length of lengths) {
    counts.set(length, (counts.get(length) ?? 0) + 1);
  }
  for (const count of counts.values()) {
    orderings /= factorial(count);
  }
  return (
    (orderings * lengths.reduce((acc, l) => acc * (probs[l] ?? 0), 1)) /
    denominator
  );
}

function factorial(n: number): number {
  let result = 1;
  for (let i = 2; i <= n; i++) {
    result *= i;
  }
  return result;
}

type Props = {
  feeders: Feeder[];
  probs: number[];
};

/**
 * A link for feeders whose sorted word lengths are exactly `target(words,
 * total)`, which returns null if no lengths qualify.
 */
function wordLengthLink(
  { feeders, probs }: Props,
  name: string,
  target: (words: number, total: number) => number[] | null,
): PartialLink | null {
  const multi = feeders.filter((f) => f.words.length > 1);
  const targets = multi.map(({ slug, words }) =>
    target(words.length, slug.length),
  );
  const matching = multi.filter(({ words }, i) => {
    const lengths = words.map((w) => w.length).sort((a, b) => a - b);
    return targets[i]?.every((l, j) => l === lengths[j]) ?? false;
  });
  if (matching.length === 0) {
    return null;
  }
  const meanFrequency = LogNum.from(
    targets.reduce((acc, t) => acc + (t ? probLengths(probs, t) : 0), 0) /
      multi.length,
  );
  const logProb = LogNum.binomialPValue(
    matching.length,
    multi.length,
    meanFrequency,
  );
  if (!logProb) {
    return null;
  }
  return {
    name: T.Join([T.Fraction(matching.length, multi.length), T.Text(name)]),
    logProb,
    description: T.Table(
      matching.map(({ slug, words }) =>
        T.Row([T.Slug(slug), T.Text(words.map((w) => w.length).join(" "))]),
      ),
    ),
  };
}

function equalWordLengths(props: Props): PartialLink | null {
  return wordLengthLink(props, "has words of equal length", (words, total) =>
    total % words === 0 ? Array<number>(words).fill(total / words) : null,
  );
}

function consecutiveWordLengths(props: Props): PartialLink | null {
  return wordLengthLink(
    props,
    "has words of consecutive lengths",
    (words, total) => {
      // Lengths s, s + 1, ..., s + words - 1 sum to total:
      const s = (total - (words * (words - 1)) / 2) / words;
      return Number.isInteger(s) && s > 0
        ? Array.from({ length: words }, (_, i) => s + i)
        : null;
    },
  );
}

/** Links about the words within multi-word feeders. */
export function phraseLinker(wordlist: Wordlist): Linker {
  let probs: number[] | undefined;
  return {
    name: T.Text("phrase links"),
    eval: (_slugs, _options, feeders) => {
      // Like word-level feature links, only when most feeders are phrases:
      const multiCount = feeders.filter((f) => f.words.length > 1).length;
      if (multiCount === 0 || multiCount < feeders.length / 2) {
        return [];
      }
      probs ??= wordLengthProbs(wordlist);
      const props = { feeders, probs };
      return [equalWordLengths(props), consecutiveWordLengths(props)].filter(
        (l): l is PartialLink => l !== null,
      );
    },
  };
}
