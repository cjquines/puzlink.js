// This is in a separate file for tree-shaking reasons.

/** One parsed input. `words.join("") === slug`; one word if unspaced. */
export type Feeder = { slug: string; words: string[] };

/**
 * Parse an input to a list of feeders.
 *
 * If the input has newlines, we split by newlines. Otherwise, if commas
 * exist, we split by commas. Otherwise, we split by spaces. Within a feeder,
 * spaces and hyphens separate words; other non-letters are dropped.
 */
export function parseFeeders(words: string | readonly string[]): Feeder[] {
  if (typeof words === "string") {
    words = words.trim();
    if (words.includes("\n")) {
      words = words.split("\n");
    } else if (words.includes(",")) {
      words = words.split(",");
    } else {
      words = words.split(" ");
    }
  }
  return words.flatMap((w) => {
    const parts = w
      .toLowerCase()
      .split(/[\s-]+/)
      .map((part) => part.replace(/[^a-z]/g, ""))
      .filter((part) => part.length > 0);
    return parts.length > 0 ? [{ slug: parts.join(""), words: parts }] : [];
  });
}

/** Parse an input to a list of slugs. See parseFeeders(). */
export function parse(words: string | readonly string[]): string[] {
  return parseFeeders(words).map((feeder) => feeder.slug);
}
