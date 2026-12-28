export interface Vec2 {
  x: number;
  y: number;
}

export interface TwoBoneResult {
  hip: Vec2;
  knee: Vec2;
  ankle: Vec2;
  foot: Vec2;
}

/**
 * Analytical two-bone inverse kinematics solver using the law of cosines.
 * `bendSign` (+1 or -1) ensures left legs always bend outward-left and
 * right legs always bend outward-right so legs never cross over the body.
 */
export function solveTwoBoneIK(
  hip: Vec2,
  target: Vec2,
  len1: number,
  len2: number,
  bendSign: 1 | -1
): TwoBoneResult {
  const dx = target.x - hip.x;
  const dy = target.y - hip.y;
  const rawDist = Math.hypot(dx, dy);
  const maxReach = len1 + len2 - 0.5;
  const minReach = Math.abs(len1 - len2) + 2;
  const dist = Math.max(minReach, Math.min(maxReach, rawDist || 0.001));

  const baseAngle = Math.atan2(dy, dx);
  const cosAngle = Math.max(
    -1,
    Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist))
  );
  const offsetAngle = Math.acos(cosAngle);
  const shoulderAngle = baseAngle + bendSign * offsetAngle;

  const knee: Vec2 = {
    x: hip.x + Math.cos(shoulderAngle) * len1,
    y: hip.y + Math.sin(shoulderAngle) * len1,
  };

  const foot: Vec2 = {
    x: hip.x + Math.cos(baseAngle) * dist,
    y: hip.y + Math.sin(baseAngle) * dist,
  };

  // Three-part look: metatarsus ankle point placed ~68% along tibia->tarsus segment.
  const ankle: Vec2 = {
    x: knee.x + (foot.x - knee.x) * 0.68,
    y: knee.y + (foot.y - knee.y) * 0.68,
  };

  return { hip, knee, ankle, foot };
}

export class DampedSpring2D {
  public x: number;
  public y: number;
  public vx = 0;
  public vy = 0;
  public targetX: number;
  public targetY: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
    this.targetX = x;
    this.targetY = y;
  }

  public setTarget(tx: number, ty: number): void {
    this.targetX = tx;
    this.targetY = ty;
  }

  public snap(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.targetX = x;
    this.targetY = y;
    this.vx = 0;
    this.vy = 0;
  }

  public step(dt: number, stiffness = 220, damping = 22): void {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const ax = (this.targetX - this.x) * stiffness - this.vx * damping;
    const ay = (this.targetY - this.y) * stiffness - this.vy * damping;
    this.vx += ax * clampedDt;
    this.vy += ay * clampedDt;
    this.x += this.vx * clampedDt;
    this.y += this.vy * clampedDt;
  }
}

export interface LegConfig {
  id: number;
  side: -1 | 1; // -1 = left, +1 = right
  pair: 0 | 1 | 2 | 3; // 0 = front pair (I), 3 = rear pair (IV)
  hipLocalX: number;
  hipLocalY: number;
  restLocalX: number;
  restLocalY: number;
  len1: number;
  len2: number;
  bendSign: 1 | -1;
}

/**
 * Generates anatomical leg placements for a golden orb-weaver hanging head-down.
 * Local coordinates assume (0,0) is the center of the cephalothorax and +Y points down.
 */
export function buildOrbWeaverLegConfigs(bodyLength: number): LegConfig[] {
  const s = bodyLength / 96; // normalize around 96 px reference spider length
  const defs: Array<{
    side: -1 | 1;
    pair: 0 | 1 | 2 | 3;
    hx: number;
    hy: number;
    rx: number;
    ry: number;
    l1: number;
    l2: number;
    bend: 1 | -1;
  }> = [
    // Pair I (front long reaching legs, point downward-outward)
    { side: -1, pair: 0, hx: -9, hy: 8, rx: -42, ry: 54, l1: 38, l2: 44, bend: 1 },
    { side: 1, pair: 0, hx: 9, hy: 8, rx: 42, ry: 54, l1: 38, l2: 44, bend: -1 },
    // Pair II (mid-front legs)
    { side: -1, pair: 1, hx: -11, hy: 2, rx: -58, ry: 22, l1: 36, l2: 40, bend: 1 },
    { side: 1, pair: 1, hx: 11, hy: 2, rx: 58, ry: 22, l1: 36, l2: 40, bend: -1 },
    // Pair III (shorter stabilizing legs)
    { side: -1, pair: 2, hx: -10, hy: -4, rx: -46, ry: -14, l1: 27, l2: 29, bend: -1 },
    { side: 1, pair: 2, hx: 10, hy: -4, rx: 46, ry: -14, l1: 27, l2: 29, bend: 1 },
    // Pair IV (rear legs arching upward along the abdomen)
    { side: -1, pair: 3, hx: -8, hy: -10, rx: -38, ry: -50, l1: 34, l2: 38, bend: -1 },
    { side: 1, pair: 3, hx: 8, hy: -10, rx: 38, ry: -50, l1: 34, l2: 38, bend: 1 },
  ];

  return defs.map((d, id) => ({
    id,
    side: d.side,
    pair: d.pair,
    hipLocalX: d.hx * s,
    hipLocalY: d.hy * s,
    restLocalX: d.rx * s,
    restLocalY: d.ry * s,
    len1: d.l1 * s,
    len2: d.l2 * s,
    bendSign: d.bend,
  }));
}
