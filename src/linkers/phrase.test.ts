import { describe, expect, test } from "vitest";
import { Wordlist } from "../lib/wordlist.js";
import { parseFeeders } from "../parse.js";
import { testLinker } from "./index.js";
import { phraseLinker } from "./phrase.js";

describe("phraseLinker", () => {
  const link = testLinker(
    phraseLinker,
    Wordlist.from([
      ...["a", "an", "the", "cat", "dog", "bird", "horse", "mouse"],
      ...["tiger", "rabbit", "giraffe", "elephant"],
    ]),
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

  test("consecutive word lengths", () => {
    expect(link(parseFeeders(["one jack", "wheat bran", "han solo", "dog"])))
      .toMatchInlineSnapshot(`
      [
        [
          "3/3 has words of consecutive lengths",
          "onejack   3 4
      wheatbran 5 4
      hansolo   3 4",
        ],
      ]
    `);
  });

  test("needs most feeders to be phrases", () => {
    expect(link(parseFeeders(["red fox", "dog", "cat"]))).toEqual([]);
  });
});
