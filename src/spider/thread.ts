export interface RopePoint {
  x: number;
  y: number;
  px: number;
  py: number;
  pinned?: boolean;
}

/**
 * 20-point Verlet silk dragline thread suspended from the viewport top edge
 * down to the orb-weaver's spinnerets.
 */
export class VerletThread {
  public points: RopePoint[] = [];
  public anchorX: number;
  public anchorY: number;
  public length: number;
  public readonly segmentCount: number;
  private damping = 0.965;
  private gravity = 0.42;

  constructor(anchorX: number, anchorY: number, initialLength: number, segmentCount = 19) {
    this.anchorX = anchorX;
    this.anchorY = anchorY;
    this.length = Math.max(12, initialLength);
    this.segmentCount = segmentCount;
    this.reset(anchorX, anchorY, this.length);
  }

  public reset(anchorX: number, anchorY: number, length: number): void {
    this.anchorX = anchorX;
    this.anchorY = anchorY;
    this.length = Math.max(12, length);
    this.points = [];
    const segLen = this.length / this.segmentCount;
    for (let i = 0; i <= this.segmentCount; i += 1) {
      const y = anchorY + i * segLen;
      this.points.push({
        x: anchorX,
        y,
        px: anchorX,
        py: y,
        pinned: i === 0,
      });
    }
  }

  public applyImpulse(vx: number, vy = 0): void {
    for (let i = 1; i < this.points.length; i += 1) {
      const pt = this.points[i];
      if (!pt) continue;
      const weight = i / this.segmentCount;
      pt.px -= vx * weight;
      pt.py -= vy * weight * 0.4;
    }
  }

  public step(endX: number, endY: number, dtScale = 1): void {
    const count = this.points.length;
    if (count < 2) return;

    const first = this.points[0]!;
    first.x = this.anchorX;
    first.y = this.anchorY;
    first.px = this.anchorX;
    first.py = this.anchorY;

    const last = this.points[count - 1]!;
    last.x = endX;
    last.y = endY;

    // Verlet integration for interior points.
    for (let i = 1; i < count - 1; i += 1) {
      const p = this.points[i]!;
      const vx = (p.x - p.px) * this.damping;
      const vy = (p.y - p.py) * this.damping;
      p.px = p.x;
      p.py = p.y;
      p.x += vx;
      p.y += vy + this.gravity * dtScale;
    }

    const totalSpan = Math.max(this.length, Math.hypot(endX - this.anchorX, endY - this.anchorY));
    const segLen = totalSpan / this.segmentCount;

    // Relax distance constraints (6 iterations keeps silk crisp without jitter).
    for (let iter = 0; iter < 6; iter += 1) {
      first.x = this.anchorX;
      first.y = this.anchorY;
      last.x = endX;
      last.y = endY;

      for (let i = 0; i < count - 1; i += 1) {
        const a = this.points[i]!;
        const b = this.points[i + 1]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const diff = (dist - segLen) / dist;
        const ox = dx * 0.5 * diff;
        const oy = dy * 0.5 * diff;

        if (i === 0) {
          b.x -= ox * 2;
          b.y -= oy * 2;
        } else if (i + 1 === count - 1) {
          a.x += ox * 2;
          a.y += oy * 2;
        } else {
          a.x += ox;
          a.y += oy;
          b.x -= ox;
          b.y -= oy;
        }
      }
    }
  }

  public sampleAt(t: number): { x: number; y: number } {
    const clamped = Math.max(0, Math.min(1, t));
    const idxFloat = clamped * (this.points.length - 1);
    const i0 = Math.floor(idxFloat);
    const i1 = Math.min(this.points.length - 1, i0 + 1);
    const f = idxFloat - i0;
    const p0 = this.points[i0] ?? { x: this.anchorX, y: this.anchorY };
    const p1 = this.points[i1] ?? p0;
    return {
      x: p0.x + (p1.x - p0.x) * f,
      y: p0.y + (p1.y - p0.y) * f,
    };
  }
}
