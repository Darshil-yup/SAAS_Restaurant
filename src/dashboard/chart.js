// Pure SVG geometry for the dashboard charts. Kept free of React so it can be
// unit-tested with `node --test`.

const round2 = (n) => Math.round(n * 100) / 100;

/** Map values onto a width x height box; the largest value touches `padTop`. */
export function chartPoints(values, { width = 640, height = 220, padX = 16, padTop = 28, padBottom = 12 } = {}) {
  const max = Math.max(0, ...values);
  const innerWidth = width - padX * 2;
  const innerHeight = height - padTop - padBottom;
  return values.map((value, i) => ({
    value,
    x: values.length === 1 ? width / 2 : padX + (innerWidth * i) / (values.length - 1),
    y: max === 0 ? padTop + innerHeight : padTop + innerHeight - (innerHeight * value) / max,
  }));
}

/** Smooth path through the points: horizontal tangents, so it never overshoots a value. */
export function linePath(points) {
  if (points.length === 0) return '';
  let d = `M ${round2(points[0].x)} ${round2(points[0].y)}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const mid = round2((a.x + b.x) / 2);
    d += ` C ${mid} ${round2(a.y)} ${mid} ${round2(b.y)} ${round2(b.x)} ${round2(b.y)}`;
  }
  return d;
}

/** The line closed down to `baselineY`, for the gradient fill under it. */
export function areaPath(points, baselineY) {
  if (points.length === 0) return '';
  const first = points[0];
  const last = points[points.length - 1];
  return `${linePath(points)} L ${round2(last.x)} ${round2(baselineY)} L ${round2(first.x)} ${round2(baselineY)} Z`;
}

/** Indices to label on the x axis: at most `max`, evenly spaced from the first point. */
export function axisTicks(count, max = 7) {
  const step = Math.max(1, Math.ceil(count / max));
  const out = [];
  for (let i = 0; i < count; i += step) out.push(i);
  return out;
}

/** Index of the point whose x is closest to `x` (used for the hover tooltip). */
export function nearestIndex(points, x) {
  let best = 0;
  for (let i = 1; i < points.length; i++) {
    if (Math.abs(points[i].x - x) < Math.abs(points[best].x - x)) best = i;
  }
  return best;
}
