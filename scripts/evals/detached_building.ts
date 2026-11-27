import type { EvalSuite } from "../runEvals.js";

export default {
  name: "Detached Building",
  source: "https://2021.puzzlerojak.org/solution/meta2",
  cases: [
    {
      slugs: `
        UNENDING STRUGGLE
        VILLAGE OFFICER
        PRODUCERS BROADCAST
        EMERALD DIAMOND
        OBLIQUE REPLIES
        GNAWING THROUGH
        TEA BIB
        CASHLESS COACHING
      `,
      expected: "has words of equal length",
    },
  ],
} satisfies EvalSuite;
