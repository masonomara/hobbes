// Words Hobbes never uses (docs/01-goal.md, Business Rules). Matching is loose on purpose, with no
// exemption for quotes or code: a false alarm is better than a miss.
const GAP = String.raw`[^\p{L}\p{N}]*`; // any spacing, dash, or markup between two words
const FEW_WORDS = String.raw`(?:[^\p{L}]+\p{L}+){0,3}?[^\p{L}]*`; // up to three words between two others
const BANNED = new RegExp(
  `(?:${[
    "complian", // compliant, compliance, noncompliant
    "guarantee",
    `ada${GAP}proof`,
    `wcag${FEW_WORDS}certif`, // also "WCAG 2.2 Level AA certified"
    String.raw`certif\p{L}*${FEW_WORDS}wcag`, // "certified to WCAG 2.2 AA"
    `lawsuit${GAP}protect`,
    `legally${GAP}safe`,
  ].join("|")})\\p{L}*`,
  "giu",
);

// Characters a reader can't see, such as soft hyphens and zero-width spaces. They could split a banned word.
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;

/** Every banned word in the text, as the reader sees it. Text goes out only when this is empty. */
export function bannedWords(text: string): string[] {
  return text.replace(INVISIBLE, "").match(BANNED) ?? [];
}
