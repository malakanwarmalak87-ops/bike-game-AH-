import type { BoostPad, PickupItem, PropItem, RampSegment } from './types';

export const PIXELS_PER_METER = 14;
export const START_GROUND_Y = 380;

export interface SurfaceSample {
  y: number;
  slope: number; // dy/dx
  normalX: number;
  normalY: number; // negative points UP
  onRamp: boolean;
  ramp?: RampSegment;
}

// Deterministic hash for stable prop & terrain features per run seed
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export class TerrainWorld {
  public seed: number;
  public ramps: RampSegment[] = [];
  public boostPads: BoostPad[] = [];
  public pickups: PickupItem[] = [];
  public props: PropItem[] = [];

  private generatedUpToX = -600;
  private nextRampX = 760;
  private nextFuelX = 1120;
  private nextNitroX = 1850;
  private nextCoinClusterX = 460;
  private nextPropX = -320;
  private idCounter = 1;

  constructor(seed = Math.random() * 10000) {
    this.seed = seed;
    this.ensureGenerated(3600);
  }

  public reset(seed = Math.random() * 10000): void {
    this.seed = seed;
    this.ramps = [];
    this.boostPads = [];
    this.pickups = [];
    this.props = [];
    this.generatedUpToX = -600;
    this.nextRampX = 760;
    this.nextFuelX = 1120;
    this.nextNitroX = 1850;
    this.nextCoinClusterX = 460;
    this.nextPropX = -320;
    this.idCounter = 1;
    this.ensureGenerated(3600);
  }

  /**
   * Smooth analytical base mountain terrain height (smaller y = higher altitude).
   * Starts flat for a welcoming launch pad, then climbs steadily into thrilling ridges and valleys.
   */
  public getGroundY(x: number): number {
    if (x < 0) {
      return START_GROUND_Y + Math.min(220, Math.pow(-x * 0.045, 2));
    }

    // Smooth entry flat zone from 0..240
    const rampIn = Math.min(1, Math.max(0, (x - 110) / 340));
    const smoothIn = rampIn * rampIn * (3 - 2 * rampIn);

    const meters = x / PIXELS_PER_METER;
    // Difficulty & vertical drama escalate cleanly with distance
    const difficulty = Math.min(1.65, 0.55 + meters / 420);

    // Overall alpine climb (negative y = UP). Gentle climb at first, steeper mountain pass later!
    const climb = -Math.pow(Math.max(0, x - 180) * 0.0082, 1.33) * 18.5;

    const p1 = this.seed * 0.13;
    const p2 = this.seed * 0.29;
    const p3 = this.seed * 0.51;

    // Rolling hills + sweeping bowls + occasional punchy crests
    const longRidge = Math.sin(x * 0.0021 + p1) * (105 * difficulty);
    const mediumHill = Math.sin(x * 0.0052 + p2) * (58 * difficulty);
    const punchCrest = Math.sin(x * 0.0112 + p3) * (20 * Math.min(1.4, difficulty));
    const microRipple = Math.sin(x * 0.023 + p1 * 2) * (4.5 * Math.min(1.2, difficulty));

    return START_GROUND_Y + climb * smoothIn + (longRidge + mediumHill + punchCrest + microRipple) * smoothIn;
  }

  public getGroundSlope(x: number): number {
    const eps = 3.0;
    return (this.getGroundY(x + eps) - this.getGroundY(x - eps)) / (eps * 2);
  }

  public getRampHeightAt(x: number, ramp: RampSegment): number {
    const t = Math.max(0, Math.min(1, (x - ramp.startX) / (ramp.endX - ramp.startX)));
    const shaped = Math.pow(t, ramp.curvePow);
    return ramp.startY + (ramp.endY - ramp.startY) * shaped;
  }

  public getRampSlopeAt(x: number, ramp: RampSegment): number {
    const len = ramp.endX - ramp.startX;
    const t = Math.max(0.001, Math.min(0.999, (x - ramp.startX) / len));
    const deriv = ramp.curvePow * Math.pow(t, ramp.curvePow - 1);
    return ((ramp.endY - ramp.startY) * deriv) / len;
  }

  public sampleSurface(x: number): SurfaceSample {
    const gY = this.getGroundY(x);
    let bestY = gY;
    let bestSlope = this.getGroundSlope(x);
    let onRamp = false;
    let matchedRamp: RampSegment | undefined;

    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      if (x >= r.startX && x <= r.endX) {
        const ry = this.getRampHeightAt(x, r);
        if (ry < bestY) {
          bestY = ry;
          bestSlope = this.getRampSlopeAt(x, r);
          onRamp = true;
          matchedRamp = r;
        }
      }
    }

    const invLen = 1 / Math.hypot(1, bestSlope);
    // Tangent is (1, slope) * invLen; upward normal (negative y) is (slope, -1) * invLen
    return {
      y: bestY,
      slope: bestSlope,
      normalX: bestSlope * invLen,
      normalY: -invLen,
      onRamp,
      ramp: matchedRamp,
    };
  }

  public isOnBoostPad(x: number): BoostPad | null {
    for (let i = 0; i < this.boostPads.length; i++) {
      const p = this.boostPads[i];
      if (x >= p.startX && x <= p.endX) return p;
    }
    return null;
  }

  public ensureGenerated(targetX: number): void {
    const pruneBefore = targetX - 5200;
    if (pruneBefore > 0) {
      this.ramps = this.ramps.filter((r) => r.endX > pruneBefore);
      this.boostPads = this.boostPads.filter((b) => b.endX > pruneBefore);
      this.pickups = this.pickups.filter((c) => c.x > pruneBefore && !c.collected);
      this.props = this.props.filter((p) => p.x > pruneBefore);
    }

    if (targetX <= this.generatedUpToX) return;

    // 1. Sky Ramps (signature high-altitude launches!)
    while (this.nextRampX < targetX) {
      const rx = this.nextRampX;
      const distMeters = rx / PIXELS_PER_METER;
      const rVal = hash(this.seed + rx * 0.017);
      const bigRamp = rVal > 0.42 || distMeters > 160;
      const length = bigRamp ? 255 + hash(rx * 0.07) * 145 : 175 + hash(rx * 0.05) * 65;
      const startY = this.getGroundY(rx) + 2;
      const endGroundY = this.getGroundY(rx + length);
      const lift = bigRamp ? 115 + hash(rx * 0.09) * 85 : 68 + hash(rx * 0.11) * 42;
      // Guarantee ramp lip towers above surrounding terrain for epic airtime
      const endY = Math.min(startY - lift * 0.85, endGroundY - lift);
      const ramp: RampSegment = {
        id: this.idCounter++,
        startX: rx,
        endX: rx + length,
        startY,
        endY,
        curvePow: bigRamp ? 1.55 : 1.38,
        deckThickness: bigRamp ? 18 : 14,
        hasBoostPad: rVal > 0.56,
        style: bigRamp ? 'truss' : 'timber',
      };
      this.ramps.push(ramp);

      if (ramp.hasBoostPad) {
        this.boostPads.push({
          id: this.idCounter++,
          startX: rx + length * 0.18,
          endX: rx + length * 0.56,
          triggeredAt: -10,
        });
      }

      // Place a guiding arc of coins soaring off the ramp lip!
      const arcCount = bigRamp ? 7 : 5;
      const launchAngle = Math.atan2(this.getRampSlopeAt(rx + length - 4, ramp), 1);
      for (let i = 0; i < arcCount; i++) {
        const t = (i + 1) / (arcCount + 0.2);
        const cx = rx + length + 55 + i * (bigRamp ? 62 : 52);
        const peakLift = (bigRamp ? 210 : 125) * Math.sin(Math.PI * t) + Math.abs(Math.sin(launchAngle)) * 45 * t;
        const cy = ramp.endY - 40 - peakLift;
        this.pickups.push({
          id: this.idCounter++,
          kind: 'coin',
          x: cx,
          y: Math.min(this.getGroundY(cx) - 44, cy),
          value: bigRamp ? 25 : 15,
          collected: false,
          bobPhase: i * 0.45,
        });
      }

      // Place warning pennant flag right before ramp start
      this.props.push({
        id: this.idCounter++,
        kind: 'flag',
        x: rx - 46,
        y: this.getGroundY(rx - 46),
        scale: bigRamp ? 1.25 : 1,
        variant: bigRamp ? 1 : 0,
        angle: Math.atan(this.getGroundSlope(rx - 46)) * 0.35,
      });

      this.nextRampX += 640 + hash(this.seed + rx * 0.13) * 480;
    }

    // 2. Fuel canisters spaced generously so skilled play keeps going
    while (this.nextFuelX < targetX) {
      const fx = this.nextFuelX;
      const surface = this.sampleSurface(fx);
      this.pickups.push({
        id: this.idCounter++,
        kind: 'fuel',
        x: fx,
        y: surface.y - 38,
        value: 100,
        collected: false,
        bobPhase: hash(fx) * Math.PI * 2,
      });
      // Slight distance ramp in fuel spacing
      const meters = fx / PIXELS_PER_METER;
      const gap = Math.min(1380, 920 + meters * 1.15);
      this.nextFuelX += gap + hash(this.seed + fx * 0.04) * 140;
    }

    // 3. Nitro canisters
    while (this.nextNitroX < targetX) {
      const nx = this.nextNitroX;
      const surface = this.sampleSurface(nx);
      this.pickups.push({
        id: this.idCounter++,
        kind: 'nitro',
        x: nx,
        y: surface.y - 42,
        value: 55,
        collected: false,
        bobPhase: hash(nx) * Math.PI * 2,
      });
      this.nextNitroX += 1180 + hash(this.seed + nx * 0.08) * 620;
    }

    // 4. Rolling ridge coin lines
    while (this.nextCoinClusterX < targetX) {
      const start = this.nextCoinClusterX;
      const count = 4 + Math.floor(hash(start * 0.19) * 3);
      for (let i = 0; i < count; i++) {
        const cx = start + i * 48;
        const surf = this.sampleSurface(cx);
        if (!surf.onRamp) {
          this.pickups.push({
            id: this.idCounter++,
            kind: 'coin',
            x: cx,
            y: surf.y - 36,
            value: 10,
            collected: false,
            bobPhase: i * 0.35,
          });
        }
      }
      this.nextCoinClusterX += 460 + hash(this.seed + start * 0.21) * 320;
    }

    // 5. Environmental props (pines, alpine boulders, distance markers, windsocks)
    while (this.nextPropX < targetX) {
      const px = this.nextPropX;
      const gy = this.getGroundY(px);
      const slope = this.getGroundSlope(px);
      const h = hash(this.seed + px * 0.031);
      const onRampFoot = this.ramps.some((r) => px > r.startX - 30 && px < r.endX + 40);

      if (!onRampFoot && px > 120) {
        if (Math.floor(px / 1400) !== Math.floor((px - 110) / 1400)) {
          this.props.push({
            id: this.idCounter++,
            kind: 'sign',
            x: px,
            y: gy,
            scale: 1,
            variant: Math.round(px / PIXELS_PER_METER),
            angle: 0,
          });
        } else if (h < 0.42) {
          this.props.push({
            id: this.idCounter++,
            kind: h < 0.22 ? 'pine' : 'spruce',
            x: px,
            y: gy + 6,
            scale: 0.72 + hash(px * 0.11) * 0.78,
            variant: Math.floor(hash(px * 0.17) * 3),
            angle: slope * 0.08,
          });
        } else if (h < 0.64) {
          this.props.push({
            id: this.idCounter++,
            kind: 'rock',
            x: px,
            y: gy + 5,
            scale: 0.6 + hash(px * 0.23) * 0.9,
            variant: Math.floor(hash(px * 0.29) * 3),
            angle: Math.atan(slope) * 0.5,
          });
        } else if (h > 0.92) {
          this.props.push({
            id: this.idCounter++,
            kind: 'windsock',
            x: px,
            y: gy,
            scale: 0.95,
            variant: 0,
            angle: 0,
          });
        }
      }

      // Guarantee a nice wooden summit sign near the starting pad
      if (px >= -20 && px < 80) {
        this.props.push({
          id: this.idCounter++,
          kind: 'windsock',
          x: 68,
          y: this.getGroundY(68),
          scale: 1.05,
          variant: 0,
          angle: 0,
        });
      }

      this.nextPropX += 85 + hash(this.seed + px * 0.09) * 115;
    }

    this.generatedUpToX = targetX;
  }
}
