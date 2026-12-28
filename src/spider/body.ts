import type { TwoBoneResult, Vec2 } from './ik';
import type { TargetCandidate } from '../types/models';

export interface BellyBead {
  x: number; // local -1..1
  y: number; // local 0..1 (0 = bottom near head, 1 = top spinnerets)
  r: number;
  color: string;
  phase: number;
}

export interface SpiderRenderState {
  centerX: number;
  centerY: number;
  rotation: number;
  bodyLength: number;
  bellyPulse: number; // 0..1
  fillProgress: number; // 0..1
  lookTarget: Vec2;
  beads: BellyBead[];
  legs: Array<{
    ik: TwoBoneResult;
    side: -1 | 1;
    pair: 0 | 1 | 2 | 3;
    reelStrandTo?: Vec2;
    bundle?: {
      type: TargetCandidate['bundleType'];
      color?: string;
      pos: Vec2;
      scale: number;
    };
  }>;
}

const SPIDER_BODY = '#1E3034';
const SPIDER_GOLD = '#E8B84B';
const SPIDER_RIM = 'rgba(238, 241, 234, 0.55)';
const SPIDER_SHADOW = 'rgba(14, 24, 27, 0.28)';

export function drawDraglineThread(
  ctx: CanvasRenderingContext2D,
  points: Vec2[]
): void {
  if (points.length < 2) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(points[0]!.x, points[0]!.y);
    for (let i = 1; i < points.length - 1; i += 1) {
      const p = points[i]!;
      const n = points[i + 1]!;
      ctx.quadraticCurveTo(p.x, p.y, (p.x + n.x) * 0.5, (p.y + n.y) * 0.5);
    }
    const last = points[points.length - 1]!;
    ctx.lineTo(last.x, last.y);
  };

  // Subtle dark contour so golden silk reads on pure white pages.
  trace();
  ctx.strokeStyle = 'rgba(30, 48, 52, 0.34)';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Golden silk core.
  trace();
  ctx.strokeStyle = SPIDER_GOLD;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Fine specular sheen offset slightly right.
  ctx.translate(0.5, 0);
  trace();
  ctx.strokeStyle = 'rgba(255, 248, 224, 0.72)';
  ctx.lineWidth = 0.6;
  ctx.stroke();

  ctx.restore();
}

export function drawWrappedBundle(
  ctx: CanvasRenderingContext2D,
  type: TargetCandidate['bundleType'],
  pos: Vec2,
  scale: number,
  color?: string
): void {
  if (scale <= 0.05) return;
  const r = 9 * scale;
  ctx.save();
  ctx.translate(pos.x, pos.y);

  // Soft silk cocoon backing.
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.15, r * 0.92, -0.18, 0, Math.PI * 2);
  ctx.fillStyle = '#F6F8F6';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = SPIDER_BODY;
  ctx.stroke();

  // Diagonal silk wrap lines.
  ctx.beginPath();
  ctx.moveTo(-r * 0.85, -r * 0.4);
  ctx.lineTo(r * 0.85, r * 0.4);
  ctx.moveTo(-r * 0.7, r * 0.45);
  ctx.lineTo(r * 0.7, -r * 0.45);
  ctx.strokeStyle = 'rgba(232, 184, 75, 0.7)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  if (type === 'color') {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
    ctx.fillStyle = color || SPIDER_GOLD;
    ctx.fill();
    ctx.strokeStyle = SPIDER_BODY;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  } else if (type === 'font') {
    ctx.fillStyle = SPIDER_BODY;
    ctx.font = `700 ${Math.max(8, Math.round(9 * scale))}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Aa', 0, 0.5);
  } else if (type === 'image') {
    ctx.fillStyle = color || '#465B5F';
    ctx.fillRect(-r * 0.46, -r * 0.36, r * 0.92, r * 0.72);
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, r * 0.25);
    ctx.lineTo(-r * 0.1, -r * 0.05);
    ctx.lineTo(r * 0.22, r * 0.22);
    ctx.lineTo(r * 0.4, r * 0.05);
    ctx.strokeStyle = '#EEF1EA';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (type === 'link') {
    ctx.strokeStyle = SPIDER_BODY;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(-r * 0.2, 0, r * 0.32, r * 0.18, -0.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(r * 0.2, 0, r * 0.32, r * 0.18, -0.3, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Text lines specimen
    ctx.strokeStyle = SPIDER_BODY;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, -r * 0.24);
    ctx.lineTo(r * 0.5, -r * 0.24);
    ctx.moveTo(-r * 0.5, 0.1);
    ctx.lineTo(r * 0.32, 0.1);
    ctx.moveTo(-r * 0.5, r * 0.26);
    ctx.lineTo(r * 0.44, r * 0.26);
    ctx.stroke();
  }

  ctx.restore();
}

function drawLegWithBandsAndHairs(
  ctx: CanvasRenderingContext2D,
  ik: TwoBoneResult,
  bodyLength: number,
  pair: 0 | 1 | 2 | 3
): void {
  const s = bodyLength / 96;
  const baseWidth = (pair === 0 ? 4.4 : pair === 2 ? 3.2 : 3.8) * s;

  // Soft shadow beneath leg
  ctx.save();
  ctx.translate(2.5 * s, 4 * s);
  ctx.beginPath();
  ctx.moveTo(ik.hip.x, ik.hip.y);
  ctx.lineTo(ik.knee.x, ik.knee.y);
  ctx.lineTo(ik.ankle.x, ik.ankle.y);
  ctx.lineTo(ik.foot.x, ik.foot.y);
  ctx.strokeStyle = 'rgba(14, 24, 27, 0.14)';
  ctx.lineWidth = baseWidth + 0.8 * s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  // Outer light rim highlight for dark-page legibility
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ik.hip.x, ik.hip.y);
  ctx.lineTo(ik.knee.x, ik.knee.y);
  ctx.lineTo(ik.ankle.x, ik.ankle.y);
  ctx.lineTo(ik.foot.x, ik.foot.y);
  ctx.strokeStyle = SPIDER_RIM;
  ctx.lineWidth = baseWidth + 1.3 * s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Segment 1: Femur (hip -> knee)
  ctx.beginPath();
  ctx.moveTo(ik.hip.x, ik.hip.y);
  ctx.lineTo(ik.knee.x, ik.knee.y);
  ctx.strokeStyle = SPIDER_BODY;
  ctx.lineWidth = baseWidth;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Gold band on femur
  const fmX = ik.hip.x + (ik.knee.x - ik.hip.x) * 0.56;
  const fmY = ik.hip.y + (ik.knee.y - ik.hip.y) * 0.56;
  const fmX2 = ik.hip.x + (ik.knee.x - ik.hip.x) * 0.72;
  const fmY2 = ik.hip.y + (ik.knee.y - ik.hip.y) * 0.72;
  ctx.beginPath();
  ctx.moveTo(fmX, fmY);
  ctx.lineTo(fmX2, fmY2);
  ctx.strokeStyle = SPIDER_GOLD;
  ctx.lineWidth = baseWidth * 0.96;
  ctx.stroke();

  // Segment 2: Patella/Tibia (knee -> ankle)
  ctx.beginPath();
  ctx.moveTo(ik.knee.x, ik.knee.y);
  ctx.lineTo(ik.ankle.x, ik.ankle.y);
  ctx.strokeStyle = SPIDER_BODY;
  ctx.lineWidth = baseWidth * 0.72;
  ctx.stroke();

  // Gold band near tibia midpoint
  const tbX = ik.knee.x + (ik.ankle.x - ik.knee.x) * 0.45;
  const tbY = ik.knee.y + (ik.ankle.y - ik.knee.y) * 0.45;
  const tbX2 = ik.knee.x + (ik.ankle.x - ik.knee.x) * 0.65;
  const tbY2 = ik.knee.y + (ik.ankle.y - ik.knee.y) * 0.65;
  ctx.beginPath();
  ctx.moveTo(tbX, tbY);
  ctx.lineTo(tbX2, tbY2);
  ctx.strokeStyle = SPIDER_GOLD;
  ctx.lineWidth = baseWidth * 0.7;
  ctx.stroke();

  // Segment 3: Metatarsus/Tarsus (ankle -> foot claw)
  ctx.beginPath();
  ctx.moveTo(ik.ankle.x, ik.ankle.y);
  ctx.lineTo(ik.foot.x, ik.foot.y);
  ctx.strokeStyle = SPIDER_BODY;
  ctx.lineWidth = Math.max(1.2, baseWidth * 0.42);
  ctx.stroke();

  // Fine sensory hairs (setae) along tibia & metatarsus
  const drawHairs = (a: Vec2, b: Vec2, count: number, hairLen: number) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    ctx.beginPath();
    for (let i = 1; i <= count; i += 1) {
      const t = i / (count + 1);
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      const slant = 0.25 * (dx / len);
      const slanty = 0.25 * (dy / len);
      ctx.moveTo(px, py);
      ctx.lineTo(px + (nx + slant) * hairLen, py + (ny + slanty) * hairLen);
      ctx.moveTo(px, py);
      ctx.lineTo(px + (-nx + slant) * hairLen, py + (-ny + slanty) * hairLen);
    }
    ctx.strokeStyle = 'rgba(30, 48, 52, 0.5)';
    ctx.lineWidth = 0.65;
    ctx.stroke();
  };

  drawHairs(ik.knee, ik.ankle, 4, 4.2 * s);
  drawHairs(ik.ankle, ik.foot, 2, 3.0 * s);

  // Subtle gold knee joint dot
  ctx.beginPath();
  ctx.arc(ik.knee.x, ik.knee.y, baseWidth * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = SPIDER_GOLD;
  ctx.fill();

  ctx.restore();
}

export function drawOrbWeaverSpider(
  ctx: CanvasRenderingContext2D,
  state: SpiderRenderState
): void {
  const s = state.bodyLength / 96;
  const pulse = 1 + state.bellyPulse * 0.08;

  // Draw optional silk reel strands first (behind legs & body)
  for (const leg of state.legs) {
    if (leg.reelStrandTo) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(leg.ik.foot.x, leg.ik.foot.y);
      ctx.lineTo(leg.reelStrandTo.x, leg.reelStrandTo.y);
      ctx.strokeStyle = SPIDER_GOLD;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Draw all 8 legs behind body carapace
  for (const leg of state.legs) {
    drawLegWithBandsAndHairs(ctx, leg.ik, state.bodyLength, leg.pair);
  }

  // Draw body centered at (centerX, centerY) hanging head-down (+Y is downward)
  ctx.save();
  ctx.translate(state.centerX, state.centerY);
  ctx.rotate(state.rotation);

  // Ambient shadow under cephalothorax & abdomen
  ctx.save();
  ctx.translate(3 * s, 5 * s);
  ctx.fillStyle = SPIDER_SHADOW;
  ctx.beginPath();
  ctx.ellipse(0, -34 * s, 16 * s * pulse, 28 * s * pulse, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 6 * s, 13 * s, 15 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // --- Long tapered oval abdomen (opisthosoma / belly), sitting ABOVE cephalothorax ---
  const bellyCenterY = -34 * s;
  const bellyRx = 16.5 * s * pulse;
  const bellyRy = 29 * s * pulse;

  const traceBelly = () => {
    ctx.beginPath();
    ctx.moveTo(0, bellyCenterY - bellyRy); // spinneret tip at top
    ctx.bezierCurveTo(
      bellyRx * 1.15,
      bellyCenterY - bellyRy * 0.72,
      bellyRx * 1.1,
      bellyCenterY + bellyRy * 0.55,
      0,
      bellyCenterY + bellyRy * 0.98
    );
    ctx.bezierCurveTo(
      -bellyRx * 1.1,
      bellyCenterY + bellyRy * 0.55,
      -bellyRx * 1.15,
      bellyCenterY - bellyRy * 0.72,
      0,
      bellyCenterY - bellyRy
    );
    ctx.closePath();
  };

  // Translucent dark-tinted belly base
  traceBelly();
  ctx.fillStyle = 'rgba(30, 48, 52, 0.86)';
  ctx.fill();

  // Clipped liquid color beads filling from bottom (near pedicel) toward top (spinnerets)
  ctx.save();
  traceBelly();
  ctx.clip();

  const fillTopY = bellyCenterY + bellyRy - state.fillProgress * (bellyRy * 2);
  if (state.fillProgress > 0.01) {
    ctx.fillStyle = 'rgba(232, 184, 75, 0.22)';
    ctx.fillRect(-bellyRx * 1.5, fillTopY, bellyRx * 3, bellyRy * 2.2);

    // Draw beads in actual colors found on the page
    for (const bead of state.beads) {
      const bx = bead.x * (bellyRx * 0.78);
      const by = bellyCenterY + bellyRy * 0.88 - bead.y * (bellyRy * 1.72 * state.fillProgress);
      const br = bead.r * s;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = bead.color;
      ctx.globalAlpha = 0.86;
      ctx.fill();
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(bx - br * 0.28, by - br * 0.28, br * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Translucent sheen & golden orb-weaver chevron bands across the belly
  ctx.strokeStyle = 'rgba(232, 184, 75, 0.72)';
  ctx.lineWidth = 2.1 * s;
  for (let b = 0; b < 3; b += 1) {
    const by = bellyCenterY + (b - 1) * 12 * s;
    ctx.beginPath();
    ctx.moveTo(-bellyRx * 0.86, by + 3.5 * s);
    ctx.quadraticCurveTo(0, by - 5.5 * s, bellyRx * 0.86, by + 3.5 * s);
    ctx.stroke();
  }

  // Dorsal curved rim reflection on left side
  ctx.beginPath();
  ctx.ellipse(-bellyRx * 0.44, bellyCenterY - 2 * s, 2.8 * s, bellyRy * 0.62, 0.14, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(238, 241, 234, 0.22)';
  ctx.fill();
  ctx.restore();

  // Outer light rim + crisp body outline on belly
  traceBelly();
  ctx.strokeStyle = SPIDER_RIM;
  ctx.lineWidth = 2.2 * s;
  ctx.stroke();
  traceBelly();
  ctx.strokeStyle = SPIDER_BODY;
  ctx.lineWidth = 1.2 * s;
  ctx.stroke();

  // Spinneret tip where the dragline silk attaches
  ctx.beginPath();
  ctx.arc(0, bellyCenterY - bellyRy, 2.2 * s, 0, Math.PI * 2);
  ctx.fillStyle = SPIDER_GOLD;
  ctx.fill();
  ctx.strokeStyle = SPIDER_BODY;
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // --- Pedicel (narrow waist) ---
  ctx.fillStyle = SPIDER_BODY;
  ctx.fillRect(-3 * s, -7 * s, 6 * s, 5 * s);

  // --- Cephalothorax (front body, head-down at +Y) ---
  ctx.beginPath();
  ctx.ellipse(0, 6 * s, 12.2 * s, 14.5 * s, 0, 0, Math.PI * 2);
  ctx.fillStyle = SPIDER_BODY;
  ctx.fill();
  ctx.strokeStyle = SPIDER_RIM;
  ctx.lineWidth = 1.6 * s;
  ctx.stroke();

  // Gold carapace marking
  ctx.beginPath();
  ctx.moveTo(0, -4 * s);
  ctx.lineTo(4.2 * s, 8 * s);
  ctx.lineTo(0, 12 * s);
  ctx.lineTo(-4.2 * s, 8 * s);
  ctx.closePath();
  ctx.fillStyle = 'rgba(232, 184, 75, 0.42)';
  ctx.fill();

  // Pedipalps flanking the mouth
  ctx.strokeStyle = SPIDER_BODY;
  ctx.lineWidth = 2.3 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-6 * s, 16 * s);
  ctx.quadraticCurveTo(-8.5 * s, 22 * s, -4.5 * s, 25 * s);
  ctx.moveTo(6 * s, 16 * s);
  ctx.quadraticCurveTo(8.5 * s, 22 * s, 4.5 * s, 25 * s);
  ctx.stroke();
  // Gold palp tips
  ctx.beginPath();
  ctx.arc(-4.5 * s, 25 * s, 1.3 * s, 0, Math.PI * 2);
  ctx.arc(4.5 * s, 25 * s, 1.3 * s, 0, Math.PI * 2);
  ctx.fillStyle = SPIDER_GOLD;
  ctx.fill();

  // --- Eight eyes (2 large anterior median + 6 smaller flanking eyes) ---
  const dx = state.lookTarget.x - state.centerX;
  const dy = state.lookTarget.y - state.centerY;
  const lookAngle = Math.atan2(dy, dx);
  const glintOx = Math.cos(lookAngle) * 0.95 * s;
  const glintOy = Math.sin(lookAngle) * 0.95 * s;

  const eyes: Array<{ x: number; y: number; r: number }> = [
    // Two large anterior median eyes
    { x: -3.6 * s, y: 16.5 * s, r: 2.35 * s },
    { x: 3.6 * s, y: 16.5 * s, r: 2.35 * s },
    // Two anterior lateral eyes
    { x: -7.5 * s, y: 14.8 * s, r: 1.25 * s },
    { x: 7.5 * s, y: 14.8 * s, r: 1.25 * s },
    // Two posterior median eyes
    { x: -3.8 * s, y: 12.2 * s, r: 1.15 * s },
    { x: 3.8 * s, y: 12.2 * s, r: 1.15 * s },
    // Two posterior lateral eyes
    { x: -8.2 * s, y: 11.4 * s, r: 1.05 * s },
    { x: 8.2 * s, y: 11.4 * s, r: 1.05 * s },
  ];

  for (const eye of eyes) {
    ctx.beginPath();
    ctx.arc(eye.x, eye.y, eye.r, 0, Math.PI * 2);
    ctx.fillStyle = '#091012';
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 184, 75, 0.55)';
    ctx.lineWidth = 0.55 * s;
    ctx.stroke();

    // Dynamic eye highlight following the active target
    ctx.beginPath();
    ctx.arc(eye.x + glintOx * 0.45, eye.y + glintOy * 0.45, Math.max(0.45, eye.r * 0.34), 0, Math.PI * 2);
    ctx.fillStyle = '#EEF1EA';
    ctx.fill();
  }

  ctx.restore();

  // Draw carried wrapped bundles on top of feet/mouth
  for (const leg of state.legs) {
    if (leg.bundle) {
      drawWrappedBundle(ctx, leg.bundle.type, leg.bundle.pos, leg.bundle.scale, leg.bundle.color);
    }
  }
}
