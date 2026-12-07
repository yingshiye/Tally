// Turn text into comparable terms: lowercase, split on anything that isn't a letter or digit, drop filler words,
// and strip the most common endings so "pipelines", "pipeline" and "piping" agree. Deliberately light: this is the
// keyword baseline that embeddings have to beat, not a search engine.
const STOP = new Set(
  (
    "a an and are as at be but by can for from has have how i in into is it its of on or our so that the their them " +
    "then there these they this to us was we were what when where which who will with you your"
  ).split(" "),
);

export function stem(word: string): string {
  // "es" only comes off words that need it ("batches" -> "batch"); otherwise only the "s" goes ("pipelines" -> "pipeline").
  const rules: [RegExp, string][] = [
    [/ies$/, "y"],
    [/(ss|x|z|ch|sh)es$/, "$1"],
    [/(ing|ed|ly)$/, ""],
    [/s$/, ""],
  ];
  for (const [re, to] of rules) {
    const next = word.replace(re, to);
    if (next !== word && next.length >= 3) return next;
  }
  return word;
}

export function terms(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 1 && !STOP.has(t)).map(stem);
}
