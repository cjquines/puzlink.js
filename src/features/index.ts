import { cache } from "../data/cache.js";
import { FeatureLogProbCache } from "../lib/keyedCache.js";
import { LetterIndices } from "../lib/letterIndices.js";
import { LogNum } from "../lib/logNum.js";
import { Wordlist } from "../lib/wordlist.js";
import type { Linker, LinkerOptions, PartialLink } from "../linkers/index.js";
import * as T from "../templating/index.js";
import { letterCountFeatures } from "./letterCount.js";
import { letterSequenceFeatures } from "./letterSequence.js";
import { otherFeatures } from "./other.js";
import { substringFeatures } from "./substring.js";
import { wordplayFeatures } from "./wordplay.js";

/**
 * Computing feature LogProbs can be expensive; so we've precomputed some
 * cached values.
 */
export const FeatureLogProbs = new FeatureLogProbCache(
  cache.featureLogProbs ?? {},
);

type Props = {
  letterIndices: LetterIndices;
  wordlist: Wordlist;
};

/**
 * A Feature is a property that a slug can have.
 *
 * Features should be as specific as possible, like "can prepend T to get a
 * word", rather than "can prepend a letter to get a word". Instead, use
 * linkers to get more general features.
 */
export type Feature = {
  /** The name of the feature; will be used for the linker name. */
  name: T.Inline;
  /** If the `slug` has the feature, returns a description. */
  property: (slug: string, props: Props) => T.Row | null;
  /**
   * Number of features in this feature's family, e.g. 26 for "can prepend
   * {letter}". Scores get a penalty based on family size.
   */
  familySize?: number;
};

function getProps(wordlist: Wordlist, slug: string): Props {
  return { letterIndices: LetterIndices.from(slug), wordlist };
}

/**
 * Words in phrases are mostly common words, which have features like "can
 * append s" far more often than the wordlist as a whole. So word-level links
 * use base rates over wordlist items with zipf at least the highest tier the
 * word reaches.
 */
export const ZIPF_TIERS = [3, 4] as const;

/** Cache key for a feature's base rates, optionally over a zipf tier. */
export function featureCacheKey(feature: Feature, minZipf?: number): string {
  const key = T.renderToText(feature.name);
  return minZipf === undefined ? key : `zipf>=${minZipf.toString()}: ${key}`;
}

/** Compute a feature's log prob over the wordlist (or a zipf tier of it). */
export function featureLogProb(
  wordlist: Wordlist,
  feature: Feature,
  minZipf?: number,
): LogNum[] {
  return wordlist.logProbByLength(
    (word) => feature.property(word, getProps(wordlist, word)) !== null,
    minZipf === undefined ? {} : { minZipf },
  );
}

/**
 * Create a binomial linker for a given feature. A binomial link is the
 * probability that at least k or at most k out of n words share the feature,
 * whichever is less.
 */
function featureLinker(wordlist: Wordlist, feature: Feature): Linker | null {
  const { name, property, familySize = 1 } = feature;
  const penalty = LogNum.from(familySize);
  // Each word position is another hypothesis per feature:
  const wordPenalty = LogNum.from(familySize * WORD_POSITIONS.length);
  const key = featureCacheKey(feature);
  FeatureLogProbs.fill(key, () => featureLogProb(wordlist, feature));
  const tierKeys = ZIPF_TIERS.map((minZipf) => {
    const tierKey = featureCacheKey(feature, minZipf);
    FeatureLogProbs.fill(tierKey, () =>
      featureLogProb(wordlist, feature, minZipf),
    );
    return [minZipf, tierKey] as const;
  }).reverse();

  return {
    name,
    eval: (slugs, options, feeders) => {
      const memo = new Map<string, T.Row | null>();
      const check = (word: string): T.Row | null => {
        let result = memo.get(word);
        if (result === undefined) {
          result = property(word, getProps(wordlist, word));
          memo.set(word, result);
        }
        return result;
      };
      const rate = (word: string) => FeatureLogProbs.get(key, word.length);
      const wordRate = (word: string) => {
        const zipf = wordlist.zipf(word) ?? -Infinity;
        const tierKey = tierKeys.find(([minZipf]) => zipf >= minZipf)?.[1];
        return FeatureLogProbs.get(tierKey ?? key, word.length);
      };

      const links: PartialLink[] = [];
      const whole = binomialLink(
        slugs.map((slug) => ({ row: check(slug), logProb: rate(slug) })),
        options,
        penalty,
      );
      if (whole) {
        links.push({ ...whole, name: T.Join([whole.name, name]) });
      }

      // Unless most feeders have multiple words, word-level links are
      // near-duplicates of the whole-slug link:
      const multiCount = feeders.filter((f) => f.words.length > 1).length;
      if (multiCount === 0 || multiCount < feeders.length / 2) {
        return links;
      }
      for (const position of WORD_POSITIONS) {
        const results = feeders.map((feeder) => {
          const words = feeder.words.filter((w) => w.length >= MIN_WORD_LENGTH);
          if (position === "some") {
            const row = words.map(check).find((r) => r !== null) ?? null;
            const logProb = LogNum.from(1).sub(
              LogNum.prod(words.map((w) => LogNum.from(1).sub(wordRate(w)))),
            );
            return { row, logProb, multi: words.length > 1 };
          }
          const word = words.at(position);
          return word === undefined
            ? { row: null, logProb: LogNum.from(0), multi: true }
            : {
                row: check(word),
                logProb: wordRate(word),
                multi: words.length > 1,
              };
        });
        // Otherwise, it's the same as the whole-slug link:
        if (!results.some((r) => r.multi && r.row)) {
          continue;
        }
        const link = binomialLink(results, options, wordPenalty);
        if (link) {
          const where =
            position === "some"
              ? T.Text("some word")
              : T.Join([T.Ordinal(position), T.Text("word")]);
          links.push({ ...link, name: T.Join([link.name, where, name]) });
        }
      }
      // Only the best of the whole-slug and word-level links, since the rest
      // restate it:
      const best = LogNum.minBy(links, (l) => l.logProb);
      return best ? [best] : [];
    },
  };
}

/** Shorter words are skipped; features assume longer slugs. */
const MIN_WORD_LENGTH = 3;

/**
 * Which word of a multi-word feeder to check a feature on. Single-word
 * feeders count as their own 0th and -1st word.
 */
const WORD_POSITIONS = [0, 1, -1, "some"] as const;

/**
 * Binomial p-value of the observed rows, given each item's base rate, times
 * the penalty. The name is just the fraction.
 */
function binomialLink(
  results: { row: T.Row | null; logProb: LogNum }[],
  options: LinkerOptions,
  penalty: LogNum,
): (PartialLink & { name: T.Inline }) | null {
  const n = results.length;
  const description = results.flatMap(({ row }) => (row ? [row] : []));
  const k = description.length;
  if (k !== 0 && k < options.minFeatureRatio * n) {
    return null;
  }
  if (k !== n && k > options.maxFeatureRatio * n) {
    return null;
  }
  const meanFrequency = LogNum.sum(results.map((r) => r.logProb)).div(
    LogNum.from(n),
  );
  const logProb = LogNum.binomialPValue(k, n, meanFrequency)?.mul(penalty);
  if (!logProb) {
    return null;
  }
  return {
    name: T.Fraction(k, n),
    description: T.Table(description),
    logProb,
  };
}

export function allFeatures(): Feature[] {
  return [
    ...letterCountFeatures(),
    ...letterSequenceFeatures(),
    ...otherFeatures(),
    ...substringFeatures(),
    ...wordplayFeatures(),
  ];
}

/** Feature-based linkers. */
export function featureLinkers(wordlist: Wordlist): Linker[] {
  return allFeatures().flatMap((feature) => {
    const linker = featureLinker(wordlist, feature);
    return linker ? [linker] : [];
  });
}

/**
 * For testing purposes. Takes a list of features, and returns
 * a function that takes a slug and returns all features it satisfies.
 */
export function makeFeatureGetter(
  features: Feature[],
  wordlist: Wordlist,
): (slug: string) => Record<string, string> {
  return (slug) => {
    const properties: Record<string, string> = {};
    for (const feature of features) {
      const property = feature.property(slug, getProps(wordlist, slug));
      if (property) {
        properties[T.renderToText(feature.name)] = property.cells
          .map((c) => {
            const content = T.renderToText(c.content);
            return c.collapsible ? `(${content})` : content;
          })
          .join(" | ");
      }
    }
    return properties;
  };
}
