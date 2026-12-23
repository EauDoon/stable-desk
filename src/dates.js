// One reader-facing date style for the review pages. Journals, exports and
// date inputs keep ISO days; only displayed text goes through here.
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

export function showDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
  if (!match || !MONTHS[match[2] - 1]) return String(value ?? "");
  return `${match[3]} ${MONTHS[match[2] - 1]} ${match[1]}`;
}

export function showTime(value) {
  const match = /T(\d{2}:\d{2})/.exec(String(value ?? ""));
  return match ? `${showDay(value)}, ${match[1]} UTC` : showDay(value);
}
