import { value, percent, count, type Sample, type Metric } from "./incident";
export function display(n: number, m: Metric) {
  return m === "rate" ? percent(n) : count(n) + (m === "p95" ? " ms" : "");
}
export function draw(
  plot: HTMLElement,
  rows: Sample[],
  index: number,
  m: Metric,
) {
  const width = plot.clientWidth || 600,
    h = 182;
  const current = rows.slice(0, index + 1);
  const max = Math.max(
    ...current.map((s) => value(s, m)),
    m === "rate" ? 1 : 4,
  );
  const step = 10 ** Math.floor(Math.log10(max / 4));
  const ceil = Math.ceil(max / 4 / step) * step * 4;
  const x = (i: number) => (i / (rows.length - 1)) * width;
  const y = (i: number) => h - (h * value(rows[i], m)) / ceil;
  const points = current.map((_, i) => x(i) + "," + y(i)).join(" ");
  const p = x(index);
  const grid = Array.from({ length: 5 }, (_, i) => {
    const n = (i * ceil) / 4;
    const label =
      m === "rate"
        ? percent(n)
        : n >= 10000
          ? Math.round(n / 1000) + "k"
          : Math.round(n);
    return (
      '<path class="guide" d="M0 ' +
      (h - (i * h) / 4) +
      "h" +
      width +
      '"/><text x="-10" y="' +
      (h - (i * h) / 4 + 4) +
      '" text-anchor="end">' +
      label +
      "</text>"
    );
  }).join("");
  const ticks = Math.min(width < 420 ? 4 : 6, rows.length - 1);
  const times = Array.from({ length: ticks + 1 }, (_, i) => {
    const k = Math.round((i * (rows.length - 1)) / ticks);
    return (
      '<text text-anchor="' +
      (i === ticks ? "end" : i === 0 ? "start" : "middle") +
      '" x="' +
      x(k) +
      '" y="212">' +
      rows[k].time +
      "</text>"
    );
  }).join("");
  const dots = current
    .map((s, i) =>
      s.event
        ? '<circle cx="' +
          x(i) +
          '" cy="' +
          y(i) +
          '" r="3.5" stroke="white" stroke-width="1.5" fill="#202521"/>'
        : "",
    )
    .join("");
  plot.innerHTML =
    '<svg aria-hidden="true" width="100%" height="220"><defs><pattern id="future" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M0 7L7 0" stroke="#e6e5df" stroke-width="1"/></pattern><linearGradient id="fill" x2="0" y2="1"><stop stop-color="#fa5323" stop-opacity=".24"/><stop offset="1" stop-color="#fa5323" stop-opacity=".02"/></linearGradient></defs>' +
    grid +
    times +
    '<rect x="' +
    p +
    '" width="' +
    (width - p) +
    '" height="' +
    h +
    '" fill="url(#future)"/><polygon points="0,' +
    h +
    " " +
    points +
    " " +
    p +
    "," +
    h +
    '" fill="url(#fill)"/><polyline points="' +
    points +
    '" stroke="#f54b23" stroke-linejoin="round" stroke-width="2.6" fill="none"/>' +
    dots +
    '<path d="M' +
    p +
    ' -8v200" stroke="#232520" stroke-width="1.5"/><circle cx="' +
    p +
    '" cy="' +
    y(index) +
    '" r="6" stroke="white" stroke-width="2" fill="#f54b23"/><rect x="' +
    (p - 8) +
    '" y="176" width="16" height="14" rx="4" fill="#212320"/><path d="M' +
    (p - 2) +
    ' 180v6m4 -6v6" stroke="white"/></svg>';
}
