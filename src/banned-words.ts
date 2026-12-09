// Words Hobbes never uses (docs/01-goal.md, Business Rules). Matching is loose on purpose, with no
// exemption for quotes or code: a false alarm is better than a miss.
const GAP = String.raw`[^\p{L}\p{N}]*`; // any spacing, dash, or markup between two words
const BANNED = new RegExp(
  `(?:${[
    "complian", // compliant, compliance, noncompliant
    "guarantee",
    `ada${GAP}proof`,
    String.raw`wcag(?:[^\p{L}]|a)*certif`, // also "WCAG 2.2 AA certified"
    `lawsuit${GAP}protect`,
    `legally${GAP}safe`,
  ].join("|")})\\p{L}*`,
  "giu",
);

/** Every banned word in the text, as written. Text goes out only when this is empty. */
export function bannedWords(text: string): string[] {
  return text.match(BANNED) ?? [];
}
