/** Distance from the centre of a step to its edge. */
export const HALF = 23;

export type Point = { x: number; y: number };

/** On a phone the plan runs downwards: the axes swap, and both are squeezed to fit the screen. */
export const place = ({ x, y }: Point, vertical: boolean): Point => (vertical ? { x: y * 0.82, y: x * 0.5 } : { x, y });

/** Leaves the source, crosses at up to 45 degrees, then runs straight into the target, like points on a track plan. */
export function track(from: Point, to: Point, vertical: boolean) {
  // Worked out along the direction of travel (a) and across it (c), then turned for vertical plans.
  const [a1, c1, a2, c2] = vertical ? [from.y, from.x, to.y, to.x] : [from.x, from.y, to.x, to.y];
  const at = (a: number, c: number) => (vertical ? `${c} ${a}` : `${a} ${c}`);
  const start = a1 + HALF;
  const end = a2 - HALF;
  if (c1 === c2) return { d: `M${at(start, c1)}L${at(end, c1)}`, label: vertical ? { x: c1 - 12, y: start + 30, textAnchor: "end" as const } : { x: start + 22, y: c1 - 10 } };
  const turn = start + 18;
  // A vertical plan changes column before the next row, so the track never runs through a label.
  const level = Math.min(turn + Math.abs(c2 - c1), vertical ? turn + 44 : end, end);
  const middle = { x: (turn + level) / 2, y: (c1 + c2) / 2 };
  return {
    d: `M${at(start, c1)}L${at(turn, c1)}L${at(level, c2)}L${at(end, c2)}`,
    label: vertical ? { x: middle.y + (c2 > c1 ? 14 : -14), y: middle.x - 6, textAnchor: c2 > c1 ? ("start" as const) : ("end" as const) } : { x: middle.x + 14, y: middle.y + 4 },
  };
}
