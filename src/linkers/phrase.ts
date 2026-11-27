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
 * Probability that the words of a phrase have equal length, given its word
 * count and total length, treating words as independent with lengths drawn
 * from `probs`.
 */
function probEqualWordLengths(
  probs: number[],
  words: number,
  total: number,
): number {
  if (total % words !== 0) {
    return 0;
  }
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
  const denominator = compositions[total] ?? 0;
  if (denominator === 0) {
    return 0;
  }
  return (probs[total / words] ?? 0) ** words / denominator;
}

type Props = {
  feeders: Feeder[];
  probs: number[];
};

function equalWordLengths({ feeders, probs }: Props): PartialLink | null {
  const multi = feeders.filter((f) => f.words.length > 1);
  const matching = multi.filter(({ words }) =>
    words.every((w) => w.length === words[0]!.length),
  );
  if (matching.length === 0) {
    return null;
  }
  const meanFrequency = LogNum.from(
    multi.reduce(
      (acc, { slug, words }) =>
        acc + probEqualWordLengths(probs, words.length, slug.length),
      0,
    ) / multi.length,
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
    name: T.Join([
      T.Fraction(matching.length, multi.length),
      T.Text("has words of equal length"),
    ]),
    logProb,
    description: T.Table(
      matching.map(({ slug, words }) =>
        T.Row([T.Slug(slug), T.Text(words.map((w) => w.length).join(" "))]),
      ),
    ),
  };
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
      return [equalWordLengths(props)].filter(
        (l): l is PartialLink => l !== null,
      );
    },
  };
}
