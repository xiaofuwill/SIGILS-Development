/**
 * Documentation-level grammar contract for SIGILS v4.3 filters.
 * This package intentionally does not normalize or rewrite user expressions.
 */
export const FILTER_SYNTAX = {
  expression: "OR groups separated by |; terms inside a group are ANDed by unquoted whitespace.",
  quoting: "Double quotes preserve whitespace and | inside a term. Backslash escapes the next character.",
  negation: "A leading ! negates a term. For package addresses, !# is the blacklist form.",
  packageAddress: "#<Create Glob pattern> matches a Create package address; # alone matches blank addresses.",
  legacyAddress: "addr:<text> retains legacy case-insensitive address substring matching.",
  glob: {
    star: "* matches zero or more characters.",
    question: "? matches exactly one Unicode code point.",
    characterSet: "[abc] matches one listed character; [a-z] matches a range; [!abc] negates a set.",
    alternatives: "{north,south} matches one alternative; nested brace groups are unsupported.",
    escape: "Backslash escapes Glob metacharacters.",
    limits: "Pattern limit: 256 UTF-8 bytes; 256 tokens; 64 expanded alternatives.",
  },
  matching: "Create address matching is case-sensitive and symmetric: the stored package address and filter address may each contain a Glob expression.",
  safety: "If an item is identified as a Create package but its address metadata is unavailable, address filters fail closed.",
} as const;

export const FILTER_EXAMPLES = [
  { expression: "#warehouse", meaning: "Package address matches warehouse." },
  { expression: "!#warehouse", meaning: "Package address does not match warehouse." },
  { expression: "#crate-?", meaning: "The final character after crate- is exactly one character." },
  { expression: "#north-*", meaning: "Address begins with north-." },
  { expression: "#{north,south}-[0-9]", meaning: "north or south followed by a digit." },
  { expression: '"#Main Depot"', meaning: "A package address containing a space; quote the term." },
  { expression: "addr:warehouse", meaning: "Legacy case-insensitive substring filter; not Glob." },
  { expression: "#warehouse @create", meaning: "Package address AND mod namespace condition." },
  { expression: "#warehouse|#factory", meaning: "Either package address condition." },
] as const;
