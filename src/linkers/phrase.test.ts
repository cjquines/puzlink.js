import { describe, expect, test } from "vitest";
import { Wordlist } from "../lib/wordlist.js";
import { parseFeeders } from "../parse.js";
import { testLinker } from "./index.js";
import { phraseLinker } from "./phrase.js";

describe("phraseLinker", () => {
  const link = testLinker(
    phraseLinker,
    Wordlist.from(["cat", "dog", "bird", "horse", "mouse", "tiger"]),
  );

  test("equal word lengths", () => {
    expect(link(parseFeeders(["red fox", "blue bird", "great tiger", "elk"])))
      .toMatchInlineSnapshot(`
      [
        [
          "3/3 has words of equal length",
          "redfox     3 3
      bluebird   4 4
      greattiger 5 5",
        ],
      ]
    `);
  });

  test("needs most feeders to be phrases", () => {
    expect(link(parseFeeders(["red fox", "dog", "cat"]))).toEqual([]);
  });
});
