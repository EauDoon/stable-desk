// One reader-facing date style for the review pages. Journals, exports and
// date inputs keep ISO days; only displayed text goes through here.
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

export function showDay(value) {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(String(value ?? ""));
  if (!match || !MONTHS[match[2] - 1]) return String(value ?? "");
  // A source can give a month and a year with no day.
  const month = `${MONTHS[match[2] - 1]} ${match[1]}`;
  return match[3] ? `${match[3]} ${month}` : month;
}

/** Show each ISO day inside a generated sentence in the same style. */
export const showDaysIn = (text) =>
  String(text ?? "").replace(/\b\d{4}-\d{2}-\d{2}\b(?!\.\w)/g, showDay);

export function showTime(value) {
  const match = /T(\d{2}:\d{2})/.exec(String(value ?? ""));
  return match ? `${showDay(value)}, ${match[1]} UTC` : showDay(value);
}
