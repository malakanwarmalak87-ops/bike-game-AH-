import { GameAudio } from './audio';
import { BIKE_PRESETS, sampleBiome } from './presets';
import { PIXELS_PER_METER, START_GROUND_Y, TerrainWorld } from './terrain';
import type {
  BikePreset,
  BikePresetId,
  ControlState,
  EndReason,
  GameState,
  HudSnapshot,
  PersistentStats,
  RampSegment,
  RunSummary,
} from './types';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
  kind: 'dust' | 'spark' | 'flame' | 'smoke' | 'confetti' | 'ring';
}

interface FloatingCallout {
  text: string;
  subtext?: string;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  scale: number;
}

interface ScarfNode {
  x: number;
  y: number;
}

const STORAGE_KEY = 'bike_high_save_v1';
const GRAVITY = 820;
const FIXED_SUBSTEPS = 4;
const MAX_PARTICLES = 220;

export class BikeHighEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private audio: GameAudio;
  private world: TerrainWorld;

  private onHudUpdate: (hud: HudSnapshot) => void;
  private onGameOver: (summary: RunSummary) => void;
  private onStatsChange: (stats: PersistentStats) => void;

  private state: GameState = 'TITLE_MENU';
  private preset: BikePreset = BIKE_PRESETS.trail;
  private stats: PersistentStats;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private worldTime = 0;
  private hudEmitTimer = 0;

  // Viewport logical size
  private viewW = 1280;
  private viewH = 720;
  private dpr = 1;

  // Bike physics state
  private bx = 120;
  private by = START_GROUND_Y - 40;
  private bvx = 0;
  private bvy = 0;
  private bAngle = 0;
  private bOmega = 0;
  private wheelRotRear = 0;
  private wheelRotFront = 0;
  private compRear = 0;
  private compFront = 0;
  private groundedRear = false;
  private groundedFront = false;
  private wasOnRamp = false;
  private lastGroundTime = 0;
  private airStartTime = 0;
  private airMinY = START_GROUND_Y;
  private airSpinAccum = 0;
  private pendingBackflips = 0;
  private pendingFrontflips = 0;
  private airFlipCooldown = 0;
  private riderLeanVisual = 0;

  // Crash visuals
  private crashed = false;
  private crashTimer = 0;
  private crashReason: EndReason = 'crash';
  private helmetX = 0;
  private helmetY = 0;
  private helmetVx = 0;
  private helmetVy = 0;
  private helmetAngle = 0;
  private helmetOmega = 0;

  // Resources & scoring
  private fuel = 100;
  private boost = 100;
  private score = 0;
  private bonusScore = 0;
  private coins = 0;
  private totalRunFlips = 0;
  private peakAltitude = 0;
  private maxDistance = 0;
  private bestAirMeters = 0;
  private comboCount = 0;
  private comboTimer = 0;
  private coinStreak = 0;
  private coinStreakTimer = 0;
  private boostActive = false;
  private boostPadTimer = 0;
  private outOfFuelTimer = 0;
  private lastBiomeId = 'meadow';

  // Camera
  private camX = 120;
  private camY = START_GROUND_Y - 120;
  private camZoom = 1;
  private shakeMag = 0;
  private hitstopTimer = 0;
  private flashAlpha = 0;
  private slowMoTimer = 0;

  // Juice
  private particles: Particle[] = [];
  private particleCursor = 0;
  private callouts: FloatingCallout[] = [];
  private scarf: ScarfNode[] = [];
  private trailPoints: { x: number; y: number; alpha: number }[] = [];

  // Inputs
  private keysHeld = new Set<string>();
  private touchControls: ControlState = {
    gas: false,
    brake: false,
    leanBack: false,
    leanForward: false,
    boost: false,
  };

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: {
      onHudUpdate: (hud: HudSnapshot) => void;
      onGameOver: (summary: RunSummary) => void;
      onStatsChange: (stats: PersistentStats) => void;
    }
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;

    this.onHudUpdate = callbacks.onHudUpdate;
    this.onGameOver = callbacks.onGameOver;
    this.onStatsChange = callbacks.onStatsChange;

    this.stats = this.loadStats();
    this.preset = BIKE_PRESETS[this.stats.selectedBike] || BIKE_PRESETS.trail;
    this.audio = new GameAudio(this.stats.muted);
    this.world = new TerrainWorld(Math.random() * 9999);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 4,
        color: '#ffffff',
        gravity: 0,
        drag: 1,
        kind: 'dust',
      });
    }

    for (let i = 0; i < 8; i++) {
      this.scarf.push({ x: this.bx - i * 6, y: this.by - 40 });
    }

    this.resetBikeState(true);
    this.handleResize();
    this.bindEvents();
    this.onStatsChange({ ...this.stats });
    this.emitHud();
    this.startLoop();
  }

  private loadStats(): PersistentStats {
    const defaults: PersistentStats = {
      bestScore: 0,
      bestAltitude: 0,
      bestDistance: 0,
      totalFlips: 0,
      selectedBike: 'trail',
      muted: false,
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<PersistentStats>;
      return {
        bestScore: Number(parsed.bestScore) || 0,
        bestAltitude: Number(parsed.bestAltitude) || 0,
        bestDistance: Number(parsed.bestDistance) || 0,
        totalFlips: Number(parsed.totalFlips) || 0,
        selectedBike: parsed.selectedBike && BIKE_PRESETS[parsed.selectedBike] ? parsed.selectedBike : 'trail',
        muted: Boolean(parsed.muted),
      };
    } catch {
      return defaults;
    }
  }

  private saveStats(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.stats));
    } catch {
      // Ignore storage quota issues
    }
    this.onStatsChange({ ...this.stats });
  }

  public getStats(): PersistentStats {
    return { ...this.stats };
  }

  public setSelectedBike(id: BikePresetId): void {
    if (!BIKE_PRESETS[id]) return;
    this.stats.selectedBike = id;
    this.preset = BIKE_PRESETS[id];
    this.saveStats();
    if (this.state === 'TITLE_MENU') {
      this.resetBikeState(true);
    }
  }

  public setMuted(muted: boolean): void {
    this.stats.muted = muted;
    this.audio.setMuted(muted);
    this.saveStats();
  }

  public toggleMute(): boolean {
    const next = !this.stats.muted;
    this.setMuted(next);
    return next;
  }

  public setTouchControl(key: keyof ControlState, active: boolean): void {
    this.audio.unlock();
    this.touchControls[key] = active;
  }

  public clearTouchControls(): void {
    this.touchControls.gas = false;
    this.touchControls.brake = false;
    this.touchControls.leanBack = false;
    this.touchControls.leanForward = false;
    this.touchControls.boost = false;
  }

  public setGameState(next: GameState): void {
    this.state = next;
    if (next === 'PAUSED' || next === 'TITLE_MENU' || next === 'GAME_OVER') {
      this.audio.updateContinuous(false, 0, false, 0, false, false);
    }
    if (next === 'TITLE_MENU') {
      this.world.reset(Math.random() * 9999);
      this.resetBikeState(true);
    }
    this.clearTouchControls();
    this.keysHeld.clear();
  }

  public startNewRun(): void {
    this.audio.unlock();
    this.world.reset(Math.random() * 9999);
    this.resetBikeState(false);
    this.state = 'PLAYING';
    this.keysHeld.clear();
    this.clearTouchControls();
    this.emitHud();
  }

  private resetBikeState(isDemo: boolean): void {
    const startX = 120;
    const surf = this.world.sampleSurface(startX);
    this.bx = startX;
    this.by = surf.y - this.preset.suspensionRest - this.preset.wheelRadius + 2;
    this.bvx = isDemo ? 240 : 0;
    this.bvy = 0;
    this.bAngle = Math.atan(surf.slope);
    this.bOmega = 0;
    this.wheelRotRear = 0;
    this.wheelRotFront = 0;
    this.compRear = 0;
    this.compFront = 0;
    this.groundedRear = true;
    this.groundedFront = true;
    this.wasOnRamp = false;
    this.lastGroundTime = this.worldTime;
    this.airStartTime = this.worldTime;
    this.airMinY = this.by;
    this.airSpinAccum = 0;
    this.pendingBackflips = 0;
    this.pendingFrontflips = 0;
    this.airFlipCooldown = 0;
    this.riderLeanVisual = 0;

    this.crashed = false;
    this.crashTimer = 0;
    this.fuel = this.preset.fuelCapacity;
    this.boost = 55;
    this.score = 0;
    this.bonusScore = 0;
    this.coins = 0;
    this.totalRunFlips = 0;
    this.peakAltitude = 0;
    this.maxDistance = 0;
    this.bestAirMeters = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.coinStreak = 0;
    this.coinStreakTimer = 0;
    this.boostActive = false;
    this.boostPadTimer = 0;
    this.outOfFuelTimer = 0;
    this.lastBiomeId = 'meadow';

    this.camX = this.bx + 150;
    this.camY = this.by - 80;
    this.camZoom = 1;
    this.shakeMag = 0;
    this.hitstopTimer = 0;
    this.flashAlpha = 0;
    this.slowMoTimer = 0;

    this.callouts = [];
    this.trailPoints = [];
    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].active = false;
    }
    for (let i = 0; i < this.scarf.length; i++) {
      this.scarf[i] = { x: this.bx - i * 7, y: this.by - 48 };
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  public dispose(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.audio.dispose();
  }

  private handleResize = (): void => {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect?.width || window.innerWidth));
    const h = Math.max(320, Math.floor(rect?.height || window.innerHeight));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.viewW = w;
    this.viewH = h;
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    if (this.state === 'PLAYING') {
      this.audio.unlock();
    }
    this.keysHeld.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keysHeld.clear();
    this.clearTouchControls();
  };

  private handleVisibility = (): void => {
    if (document.hidden) {
      this.keysHeld.clear();
      this.clearTouchControls();
    }
  };

  private getControls(): ControlState {
    if (this.state === 'TITLE_MENU') {
      // Smooth autopilot demo driving across sunlit golden ridges
      const angleNorm = Math.atan2(Math.sin(this.bAngle), Math.cos(this.bAngle));
      const grounded = this.groundedRear || this.groundedFront;
      return {
        gas: this.bvx < 540,
        brake: false,
        leanBack: !grounded && angleNorm > 0.25,
        leanForward: !grounded && angleNorm < -0.25,
        boost: !grounded && this.bvy < -40 && Math.abs(angleNorm) < 0.4,
      };
    }

    if (this.state !== 'PLAYING' || this.crashed) {
      return { gas: false, brake: false, leanBack: false, leanForward: false, boost: false };
    }

    const k = this.keysHeld;
    return {
      gas: k.has('KeyW') || k.has('ArrowUp') || this.touchControls.gas,
      brake: k.has('KeyS') || k.has('ArrowDown') || this.touchControls.brake,
      leanBack: k.has('KeyA') || k.has('ArrowLeft') || this.touchControls.leanBack,
      leanForward: k.has('KeyD') || k.has('ArrowRight') || this.touchControls.leanForward,
      boost: k.has('ShiftLeft') || k.has('ShiftRight') || k.has('Space') || this.touchControls.boost,
    };
  }

  private startLoop(): void {
    this.lastFrameTime = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const clampedDt = Math.min(Math.max(rawDt, 0.001), 0.05);

      this.update(clampedDt);
      this.render();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(dt: number): void {
    if (this.state === 'PAUSED') return;

    this.worldTime += dt;
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.8);
    this.shakeMag = Math.max(0, this.shakeMag - dt * 26);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    let simDt = dt;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= dt;
      simDt = dt * 0.58;
    }

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }
    if (this.coinStreakTimer > 0) {
      this.coinStreakTimer -= dt;
      if (this.coinStreakTimer <= 0) this.coinStreak = 0;
    }
    if (this.airFlipCooldown > 0) {
      this.airFlipCooldown -= dt;
    }
    if (this.boostPadTimer > 0) {
      this.boostPadTimer -= simDt;
    }

    const controls = this.getControls();
    this.world.ensureGenerated(this.bx + 2600);

    if (this.crashed) {
      this.updateCrash(simDt);
    } else if (this.state === 'PLAYING' || this.state === 'TITLE_MENU') {
      this.updatePhysics(simDt, controls);
      this.updatePickups();
      this.updateScarf(simDt);
    }

    this.updateParticles(simDt);
    this.updateCallouts(dt);
    this.updateCamera(dt);

    // Update trail when boosting or high speed airborne
    if ((this.boostActive || (!this.groundedRear && !this.groundedFront && Math.hypot(this.bvx, this.bvy) > 480)) && !this.crashed) {
      this.trailPoints.push({ x: this.bx, y: this.by, alpha: this.boostActive ? 0.65 : 0.35 });
      if (this.trailPoints.length > 26) this.trailPoints.shift();
    }
    for (let i = this.trailPoints.length - 1; i >= 0; i--) {
      this.trailPoints[i].alpha -= dt * 2.2;
      if (this.trailPoints[i].alpha <= 0) this.trailPoints.splice(i, 1);
    }

    // Update biome milestone callout during active play
    if (this.state === 'PLAYING' && !this.crashed) {
      const curAlt = this.getCurrentAltitude();
      const b = sampleBiome(curAlt);
      if (b.id !== this.lastBiomeId && curAlt > 15) {
        this.lastBiomeId = b.id;
        this.spawnCallout(b.name, `${curAlt}m Altitude`, this.bx, this.by - 110, '#FFF7D6', 1.2);
        this.spawnConfetti(this.bx, this.by - 60, 14);
      }
    }

    // Audio continuous update
    const speedMag = Math.hypot(this.bvx, this.bvy);
    const rpmNorm = Math.min(1, speedMag / this.preset.maxSpeed);
    const airborne = !this.groundedRear && !this.groundedFront;
    this.audio.updateContinuous(
      this.state === 'PLAYING' && !this.crashed && this.fuel > 0,
      rpmNorm,
      controls.gas,
      rpmNorm,
      airborne,
      this.boostActive
    );

    // Emit HUD snapshot ~20fps so React never throttles the 60fps canvas loop
    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.05) {
      this.hudEmitTimer = 0;
      if (this.state === 'PLAYING') {
        this.emitHud();
      }
    }
  }

  private updatePhysics(dt: number, controls: ControlState): void {
    const isDemo = this.state === 'TITLE_MENU';
    const subDt = dt / FIXED_SUBSTEPS;
    const p = this.preset;
    const halfBase = p.wheelBase * 0.5;
    const inertia = 560 * p.chassisMass; // Rotational inertia calibrated for snappy flips

    // Visual rider lean
    const targetLean = (controls.leanForward ? 1 : 0) - (controls.leanBack ? 1 : 0);
    this.riderLeanVisual += (targetLean - this.riderLeanVisual) * Math.min(1, dt * 11);

    // Boost logic
    const wantsBoost = controls.boost && this.boost > 1 && (isDemo || this.fuel > 0);
    this.boostActive = wantsBoost;
    if (wantsBoost && !isDemo) {
      this.boost = Math.max(0, this.boost - p.boostBurnRate * dt);
    }

    // Fuel drain logic (never runs out on title demo)
    if (!isDemo) {
      const burnMult = controls.gas ? 1.0 : controls.brake ? 0.55 : 0.28;
      this.fuel = Math.max(0, this.fuel - p.fuelBurnRate * burnMult * dt);
    }

    const canDrive = isDemo || this.fuel > 0;
    const prevAirborne = !this.groundedRear && !this.groundedFront;
    let landedThisStep = false;
    let landingImpactMax = 0;
    let onAnyRamp = false;

    for (let step = 0; step < FIXED_SUBSTEPS; step++) {
      const cosA = Math.cos(this.bAngle);
      const sinA = Math.sin(this.bAngle);

      // Local axes: fwd = (cos, sin), down = (-sin, cos), up = (sin, -cos)
      const downX = -sinA;
      const downY = cosA;

      let fxTotal = 0;
      let fyTotal = GRAVITY * p.chassisMass;
      let tauTotal = 0;

      // Air drag (mild so high jumps soar gloriously!)
      fxTotal -= this.bvx * 0.085;
      fyTotal -= this.bvy * 0.032;

      // Boost thrust along bike forward axis
      if (this.boostActive || this.boostPadTimer > 0) {
        const thrust = this.boostPadTimer > 0 ? p.boostForce * 1.18 : p.boostForce;
        fxTotal += cosA * thrust;
        fyTotal += sinA * thrust;
      }

      const wheels: Array<{ side: -1 | 1; isRear: boolean }> = [
        { side: -1, isRear: true },
        { side: 1, isRear: false },
      ];

      let anyGrounded = false;
      let rearGroundNow = false;
      let frontGroundNow = false;

      for (const w of wheels) {
        // Hub rest position relative to chassis center
        const mountX = cosA * (w.side * halfBase);
        const mountY = sinA * (w.side * halfBase);
        const hubRestX = this.bx + mountX + downX * p.suspensionRest;
        const hubRestY = this.by + mountY + downY * p.suspensionRest;

        const surf = this.world.sampleSurface(hubRestX);
        const wheelBottomY = hubRestY + p.wheelRadius;
        const pen = wheelBottomY - surf.y;

        if (pen > 0 && surf.normalY < -0.15) {
          anyGrounded = true;
          if (w.isRear) rearGroundNow = true;
          else frontGroundNow = true;
          if (surf.onRamp) onAnyRamp = true;

          // Check boost pad trigger
          const pad = this.world.isOnBoostPad(hubRestX);
          if (pad && this.worldTime - pad.triggeredAt > 1.2) {
            pad.triggeredAt = this.worldTime;
            this.boostPadTimer = 0.55;
            this.boost = Math.min(p.boostCapacity, this.boost + 24);
            this.shakeMag = Math.max(this.shakeMag, 6);
            if (!isDemo) {
              this.audio.playBoostPad();
              this.spawnCallout('BOOST!', undefined, this.bx, this.by - 88, '#FDE047', 1.05);
            }
            this.spawnBurst(hubRestX, surf.y - 6, 12, '#FDE047', 'spark', 280);
          }

          const comp = Math.min(p.suspensionMaxCompress + 18, pen);
          if (w.isRear) this.compRear = comp;
          else this.compFront = comp;

          // Lever arm from chassis COM to contact point
          const rx = mountX + downX * (p.suspensionRest - Math.min(p.suspensionMaxCompress, comp) + p.wheelRadius);
          const ry = mountY + downY * (p.suspensionRest - Math.min(p.suspensionMaxCompress, comp) + p.wheelRadius);

          // Point velocity at contact
          const vpx = this.bvx - this.bOmega * ry;
          const vpy = this.bvy + this.bOmega * rx;
          const vDotN = vpx * surf.normalX + vpy * surf.normalY;

          if (vDotN < -160) {
            landingImpactMax = Math.max(landingImpactMax, -vDotN);
          }

          // Spring-damper normal force
          const springF = comp * p.springStiffness;
          const dampF = -vDotN * p.springDamping;
          const normalForce = Math.max(0, springF + dampF);

          const nfx = surf.normalX * normalForce;
          const nfy = surf.normalY * normalForce;
          fxTotal += nfx;
          fyTotal += nfy;
          tauTotal += (rx * nfy - ry * nfx) * 0.42;

          // Hard floor clamp so wheels never tunnel on steep landings
          if (pen > p.suspensionMaxCompress + 6) {
            const pushOut = pen - (p.suspensionMaxCompress + 6);
            this.bx += surf.normalX * pushOut * 0.4;
            this.by += surf.normalY * pushOut * 0.85;
            if (vDotN < 0) {
              this.bvx -= surf.normalX * vDotN * 0.35;
              this.bvy -= surf.normalY * vDotN * 0.55;
            }
          }

          // Surface tangent (points forward-right)
          const tanX = -surf.normalY;
          const tanY = surf.normalX;
          const vDotT = vpx * tanX + vpy * tanY;

          // Rear wheel primary drive + light AWD feel for steep alpine climbs
          const driveShare = w.isRear ? 0.72 : 0.28;
          let traction = 0;

          if (controls.gas && canDrive) {
            const speedRatio = Math.max(0, Math.min(1, vDotT / p.maxSpeed));
            traction += p.engineForce * driveShare * (1 - speedRatio * 0.58);
            // Wheelie torque when hammering gas on ground
            if (w.isRear) tauTotal -= 195 * (1 - speedRatio * 0.5);
          }

          if (controls.brake && canDrive) {
            if (vDotT > 25) {
              traction -= p.brakeForce * driveShare * 1.15;
            } else if (vDotT > -240) {
              traction -= p.brakeForce * driveShare * 0.65;
            }
          }

          // Subtle rolling resistance
          traction -= vDotT * 0.22;

          fxTotal += tanX * traction;
          fyTotal += tanY * traction;

          // Spin wheels to match surface speed
          const wheelOmega = vDotT / p.wheelRadius;
          if (w.isRear) this.wheelRotRear += wheelOmega * subDt;
          else this.wheelRotFront += wheelOmega * subDt;
        } else {
          // Relax suspension visually in air
          if (w.isRear) {
            this.compRear = Math.max(0, this.compRear - 120 * subDt);
            this.wheelRotRear += (controls.gas && canDrive ? 24 : 5) * subDt;
          } else {
            this.compFront = Math.max(0, this.compFront - 120 * subDt);
            this.wheelRotFront += 4 * subDt;
          }
        }
      }

      // Lean torque (both ground wheelies & snappy mid-air flips!)
      const leanInput = (controls.leanForward ? 1 : 0) - (controls.leanBack ? 1 : 0);
      if (anyGrounded) {
        tauTotal += leanInput * p.groundTorque * inertia * 0.78;
        // Subtle upright stabilizing torque on gentle ground contact so bike rides smoothly
        const surfCenter = this.world.sampleSurface(this.bx);
        const targetAngle = Math.atan(surfCenter.slope);
        const angleErr = Math.atan2(Math.sin(this.bAngle - targetAngle), Math.cos(this.bAngle - targetAngle));
        if (Math.abs(leanInput) < 0.01 && Math.abs(angleErr) < 0.95) {
          tauTotal -= angleErr * 2800 + this.bOmega * 520;
        }
      } else {
        tauTotal += leanInput * p.airTorque * inertia;
        // Slight angular damping in air
        this.bOmega *= Math.pow(0.24, subDt);
      }

      // Integrate chassis
      this.bvx += (fxTotal / p.chassisMass) * subDt;
      this.bvy += (fyTotal / p.chassisMass) * subDt;

      // Clamp extreme horizontal/vertical runaway velocities
      this.bvx = Math.max(-320, Math.min(1260, this.bvx));
      this.bvy = Math.max(-1180, Math.min(1080, this.bvy));

      this.bx += this.bvx * subDt;
      this.by += this.bvy * subDt;

      // Keep behind start wall softly
      if (this.bx < -120) {
        this.bx = -120;
        this.bvx = Math.max(0, this.bvx);
      }

      this.bOmega += (tauTotal / inertia) * subDt;
      this.bOmega = Math.max(-10.5, Math.min(10.5, this.bOmega));
      if (anyGrounded) {
        this.bOmega *= Math.pow(0.08, subDt);
      }

      const prevAngle = this.bAngle;
      this.bAngle += this.bOmega * subDt;

      // Track flip accumulation while airborne
      if (!anyGrounded) {
        this.airSpinAccum += this.bAngle - prevAngle;
        const flipThresh = Math.PI * 1.78; // Generous ~320deg feels great!
        if (this.airSpinAccum <= -flipThresh && this.airFlipCooldown <= 0) {
          this.airSpinAccum += Math.PI * 2;
          this.pendingBackflips++;
          this.airFlipCooldown = 0.14;
          if (!isDemo) {
            const totalPending = this.pendingBackflips + this.pendingFrontflips;
            this.audio.playFlip(totalPending);
            this.slowMoTimer = Math.max(this.slowMoTimer, totalPending >= 2 ? 0.22 : 0.12);
            this.spawnBurst(this.bx, this.by, 14, '#FDE047', 'spark', 220);
            this.spawnCallout(
              totalPending >= 2 ? `BACKFLIP ×${totalPending}` : 'BACKFLIP!',
              'Stuck it in the air',
              this.bx,
              this.by - 88,
              '#FDE047',
              1.18
            );
          }
        } else if (this.airSpinAccum >= flipThresh && this.airFlipCooldown <= 0) {
          this.airSpinAccum -= Math.PI * 2;
          this.pendingFrontflips++;
          this.airFlipCooldown = 0.14;
          if (!isDemo) {
            const totalPending = this.pendingBackflips + this.pendingFrontflips;
            this.audio.playFlip(totalPending);
            this.slowMoTimer = Math.max(this.slowMoTimer, totalPending >= 2 ? 0.22 : 0.12);
            this.spawnBurst(this.bx, this.by, 14, '#38BDF8', 'spark', 220);
            this.spawnCallout(
              totalPending >= 2 ? `FRONTFLIP ×${totalPending}` : 'FRONTFLIP!',
              'Nailed the rotation',
              this.bx,
              this.by - 88,
              '#7DD3FC',
              1.18
            );
          }
        }
      }

      if (this.groundedRear !== rearGroundNow || this.groundedFront !== frontGroundNow) {
        if ((rearGroundNow || frontGroundNow) && prevAirborne) {
          landedThisStep = true;
        }
      }

      this.groundedRear = rearGroundNow;
      this.groundedFront = frontGroundNow;

      // Head / roof crash check (skip in demo mode so background keeps cruising!)
      if (!isDemo && this.checkHeadCrash()) {
        this.triggerCrash('crash');
        return;
      }
    }

    const nowAirborne = !this.groundedRear && !this.groundedFront;

    // Launch off ramp lip! Crisp juicy jump feel
    if (nowAirborne && !prevAirborne) {
      this.airStartTime = this.worldTime;
      this.airMinY = this.by;
      this.airSpinAccum = 0;
      if (this.wasOnRamp && this.bvx > 200) {
        this.bvy -= 42;
        this.spawnBurst(this.bx, this.by + 20, 10, '#E8C391', 'dust', 160);
      }
    }

    if (nowAirborne) {
      this.airMinY = Math.min(this.airMinY, this.by);
    }

    // Track ramp state for lip launch bonus
    this.wasOnRamp = onAnyRamp;

    // Evaluate landing bonuses & particles
    if ((landedThisStep || (!nowAirborne && prevAirborne)) && this.worldTime - this.airStartTime > 0.28) {
      const airDuration = this.worldTime - this.airStartTime;
      const surf = this.world.sampleSurface(this.bx);
      const slopeAngle = Math.atan(surf.slope);
      const relAngle = Math.abs(Math.atan2(Math.sin(this.bAngle - slopeAngle), Math.cos(this.bAngle - slopeAngle)));
      const perfect = relAngle < 0.34;
      const airHeightMeters = Math.max(0, Math.round((surf.y - this.airMinY) / PIXELS_PER_METER));
      const flipsLanded = this.pendingBackflips + this.pendingFrontflips;
      const impactNorm = Math.min(1, landingImpactMax / 620);

      if (!isDemo) {
        this.audio.playLanding(impactNorm, perfect || flipsLanded > 0);
        this.shakeMag = Math.max(this.shakeMag, impactNorm * 8.5 + (flipsLanded > 0 ? 4 : 0));
        if (impactNorm > 0.65 || flipsLanded > 0) {
          this.hitstopTimer = Math.max(this.hitstopTimer, flipsLanded > 0 ? 0.045 : 0.025);
        }

        // Dust ring burst on touchdown
        this.spawnDustRing(this.bx, surf.y - 4, 14 + Math.round(impactNorm * 10));

        if (flipsLanded > 0) {
          this.comboCount += flipsLanded;
          this.comboTimer = 5.5;
          this.totalRunFlips += flipsLanded;
          const pts = flipsLanded * 350 * (flipsLanded >= 2 ? 2 : 1) + (perfect ? 200 : 0);
          this.bonusScore += pts;
          this.boost = Math.min(p.boostCapacity, this.boost + flipsLanded * 30);
          this.bvx = Math.min(p.maxSpeed * 1.15, this.bvx + (perfect ? 140 : 85));
          this.spawnConfetti(this.bx, this.by - 40, 12 + flipsLanded * 6);
          this.spawnCallout(
            flipsLanded >= 2 ? `${flipsLanded}× FLIP COMBO!` : 'STUNT LANDED!',
            `+${pts} pts · Nitro +${Math.min(100, flipsLanded * 30)}%`,
            this.bx,
            this.by - 95,
            '#10B981',
            1.28
          );
        } else if (airHeightMeters >= 7 && airDuration > 0.85) {
          const pts = airHeightMeters * 18 + (perfect ? 150 : 0);
          this.bonusScore += pts;
          this.boost = Math.min(p.boostCapacity, this.boost + (perfect ? 18 : 10));
          this.bestAirMeters = Math.max(this.bestAirMeters, airHeightMeters);
          this.spawnCallout(
            perfect ? 'PERFECT LANDING' : `BIG AIR ${airHeightMeters}m`,
            `+${pts} pts`,
            this.bx,
            this.by - 88,
            perfect ? '#10B981' : '#FFF7D6',
            1.1
          );
        }
      }

      this.pendingBackflips = 0;
      this.pendingFrontflips = 0;
      this.airSpinAccum = 0;
      this.lastGroundTime = this.worldTime;
    }

    // Continuous dust / exhaust / flame particles
    if ((this.groundedRear || this.groundedFront) && controls.gas && canDrive && Math.abs(this.bvx) > 90 && Math.random() < 0.55) {
      const cosA = Math.cos(this.bAngle);
      const sinA = Math.sin(this.bAngle);
      const wx = this.bx - cosA * halfBase;
      const wy = this.by - sinA * halfBase + p.suspensionRest + p.wheelRadius - 4;
      const biome = sampleBiome(this.getCurrentAltitude());
      this.spawnParticle(
        wx - Math.random() * 6,
        wy,
        -this.bvx * 0.25 - Math.random() * 60,
        -30 - Math.random() * 65,
        0.35 + Math.random() * 0.28,
        4 + Math.random() * 5,
        biome.soilTop,
        240,
        0.95,
        'dust'
      );
    }

    if ((this.boostActive || this.boostPadTimer > 0)) {
      const cosA = Math.cos(this.bAngle);
      const sinA = Math.sin(this.bAngle);
      const exX = this.bx - cosA * 34 + sinA * 8;
      const exY = this.by - sinA * 34 - cosA * 8;
      for (let i = 0; i < 2; i++) {
        this.spawnParticle(
          exX,
          exY,
          -cosA * (260 + Math.random() * 140) + this.bvx * 0.35,
          -sinA * (260 + Math.random() * 140) + (Math.random() - 0.5) * 70,
          0.16 + Math.random() * 0.12,
          7 + Math.random() * 6,
          Math.random() > 0.38 ? '#F59E0B' : '#38BDF8',
          -60,
          0.92,
          'flame'
        );
      }
    } else if (controls.gas && canDrive && Math.random() < 0.22) {
      const cosA = Math.cos(this.bAngle);
      const sinA = Math.sin(this.bAngle);
      this.spawnParticle(
        this.bx - cosA * 32,
        this.by - sinA * 32 + 4,
        -cosA * 70 + this.bvx * 0.2,
        -25 - Math.random() * 30,
        0.45,
        5 + Math.random() * 4,
        'rgba(240, 240, 240, 0.5)',
        -50,
        0.94,
        'smoke'
      );
    }

    // Track altitude, distance, and score
    if (!isDemo) {
      const curAlt = this.getCurrentAltitude();
      const curDist = Math.max(0, Math.round((this.bx - 120) / PIXELS_PER_METER));
      this.peakAltitude = Math.max(this.peakAltitude, curAlt);
      this.maxDistance = Math.max(this.maxDistance, curDist);
      this.score = this.maxDistance * 4 + this.peakAltitude * 12 + this.bonusScore;

      // Out of fuel graceful coast-down check
      if (this.fuel <= 0 && Math.abs(this.bvx) < 35 && (this.groundedRear || this.groundedFront)) {
        this.outOfFuelTimer += dt;
        if (this.outOfFuelTimer > 1.35) {
          this.triggerCrash('fuel');
        }
      } else {
        this.outOfFuelTimer = 0;
      }
    } else if (this.bx > 9500) {
      // Loop background demo smoothly
      this.world.reset(Math.random() * 9999);
      this.resetBikeState(true);
    }
  }

  private checkHeadCrash(): boolean {
    const cosA = Math.cos(this.bAngle);
    const sinA = Math.sin(this.bAngle);
    // Rider helmet world position (~52px above bike center along local up)
    const headX = this.bx + sinA * 48 - cosA * (6 - this.riderLeanVisual * 12);
    const headY = this.by - cosA * 48 - sinA * (6 - this.riderLeanVisual * 12);
    const surf = this.world.sampleSurface(headX);

    const slopeAngle = Math.atan(surf.slope);
    const relAngle = Math.abs(Math.atan2(Math.sin(this.bAngle - slopeAngle), Math.cos(this.bAngle - slopeAngle)));

    // Only crash when upside-down/heavily tipped AND helmet penetrates ground
    if (headY + 10 > surf.y && relAngle > 1.25) {
      return true;
    }
    return false;
  }

  private triggerCrash(reason: EndReason): void {
    if (this.crashed) return;
    this.crashed = true;
    this.crashReason = reason;
    this.crashTimer = 0;
    this.boostActive = false;

    const cosA = Math.cos(this.bAngle);
    const sinA = Math.sin(this.bAngle);
    this.helmetX = this.bx + sinA * 48;
    this.helmetY = this.by - cosA * 48;
    this.helmetVx = this.bvx * 0.55 + (Math.random() - 0.5) * 140;
    this.helmetVy = -260;
    this.helmetAngle = this.bAngle;
    this.helmetOmega = (Math.random() > 0.5 ? 1 : -1) * 9;

    if (reason === 'crash') {
      this.hitstopTimer = 0.065;
      this.shakeMag = 16;
      this.flashAlpha = 0.55;
      this.audio.playCrash();
      this.spawnBurst(this.helmetX, this.helmetY, 26, '#F59E0B', 'spark', 420);
      this.spawnBurst(this.bx, this.by, 18, '#E63946', 'dust', 300);
      this.spawnCallout('WIPEOUT!', 'Press R or Enter to retry', this.bx, this.by - 88, '#E63946', 1.32);
    } else {
      this.spawnCallout('OUT OF FUEL', 'Catch fuel cans on the ridge', this.bx, this.by - 88, '#F59E0B', 1.25);
    }
    this.emitHud();
  }

  private updateCrash(dt: number): void {
    this.crashTimer += dt;
    this.bvx *= Math.pow(0.18, dt);
    this.bvy += GRAVITY * 0.85 * dt;
    this.bx += this.bvx * dt;
    this.by += this.bvy * dt;
    const surf = this.world.sampleSurface(this.bx);
    if (this.by + 20 > surf.y) {
      this.by = surf.y - 20;
      this.bvy = -Math.abs(this.bvy) * 0.25;
      this.bOmega *= 0.6;
    }

    if (this.crashReason === 'crash') {
      this.helmetVy += GRAVITY * 0.9 * dt;
      this.helmetX += this.helmetVx * dt;
      this.helmetY += this.helmetVy * dt;
      this.helmetAngle += this.helmetOmega * dt;
      const hs = this.world.sampleSurface(this.helmetX);
      if (this.helmetY + 11 > hs.y) {
        this.helmetY = hs.y - 11;
        this.helmetVy = -Math.abs(this.helmetVy) * 0.42;
        this.helmetVx *= 0.68;
        this.helmetOmega *= 0.72;
      }
    }

    if (this.crashTimer >= 1.05 && this.state === 'PLAYING') {
      this.finishRun();
    }
  }

  private finishRun(): void {
    const newBestScore = this.score > this.stats.bestScore;
    const newBestAltitude = this.peakAltitude > this.stats.bestAltitude;
    const newBestDistance = this.maxDistance > this.stats.bestDistance;

    if (newBestScore) this.stats.bestScore = this.score;
    if (newBestAltitude) this.stats.bestAltitude = this.peakAltitude;
    if (newBestDistance) this.stats.bestDistance = this.maxDistance;
    this.stats.totalFlips += this.totalRunFlips;
    this.saveStats();

    const summary: RunSummary = {
      reason: this.crashReason,
      score: this.score,
      peakAltitude: this.peakAltitude,
      distance: this.maxDistance,
      flips: this.totalRunFlips,
      coins: this.coins,
      bestAirMeters: this.bestAirMeters,
      newBestScore,
      newBestAltitude,
      newBestDistance,
      biomeReached: sampleBiome(this.peakAltitude).name,
      bikeId: this.preset.id,
    };

    this.setGameState('GAME_OVER');
    this.onGameOver(summary);
  }

  private updatePickups(): void {
    const isDemo = this.state === 'TITLE_MENU';
    const pickupRadius = 46;
    const pickupRadiusSq = pickupRadius * pickupRadius;

    for (let i = 0; i < this.world.pickups.length; i++) {
      const item = this.world.pickups[i];
      if (item.collected) continue;
      if (Math.abs(item.x - this.bx) > 120) continue;

      const dx = item.x - this.bx;
      const dy = item.y - this.by;
      if (dx * dx + dy * dy <= pickupRadiusSq) {
        item.collected = true;
        if (isDemo) continue;

        if (item.kind === 'coin') {
          this.coins++;
          this.coinStreak++;
          this.coinStreakTimer = 2.1;
          this.bonusScore += item.value;
          this.audio.playCoin(this.coinStreak);
          this.spawnBurst(item.x, item.y, 7, '#FDE047', 'spark', 150);
        } else if (item.kind === 'fuel') {
          this.fuel = this.preset.fuelCapacity;
          this.bonusScore += 100;
          this.audio.playFuel();
          this.spawnBurst(item.x, item.y, 14, '#EF4444', 'spark', 200);
          this.spawnCallout('FUEL FULL!', '+100 pts', item.x, item.y - 24, '#FCA5A5', 1.12);
        } else if (item.kind === 'nitro') {
          this.boost = Math.min(this.preset.boostCapacity, this.boost + item.value);
          this.bonusScore += 120;
          this.audio.playNitro();
          this.spawnBurst(item.x, item.y, 14, '#38BDF8', 'spark', 220);
          this.spawnCallout('NITRO +55%', '+120 pts', item.x, item.y - 24, '#7DD3FC', 1.08);
        }
      }
    }
  }

  private updateScarf(dt: number): void {
    const cosA = Math.cos(this.bAngle);
    const sinA = Math.sin(this.bAngle);
    const anchorX = this.bx + sinA * 38 - cosA * (12 - this.riderLeanVisual * 12);
    const anchorY = this.by - cosA * 38 - sinA * (12 - this.riderLeanVisual * 12);

    this.scarf[0].x = anchorX;
    this.scarf[0].y = anchorY;

    const windX = -Math.max(120, this.bvx * 0.45);
    for (let i = 1; i < this.scarf.length; i++) {
      const prev = this.scarf[i - 1];
      const cur = this.scarf[i];
      cur.x += windX * dt * 0.35;
      cur.y += (Math.sin(this.worldTime * 16 + i * 0.9) * 58 + 30) * dt;

      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      const dist = Math.hypot(dx, dy) || 1;
      const segLen = 6.5;
      cur.x = prev.x + (dx / dist) * segLen;
      cur.y = prev.y + (dy / dist) * segLen;
    }
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      if (!pt.active) continue;
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.active = false;
        continue;
      }
      pt.vy += pt.gravity * dt;
      const dragPow = Math.pow(pt.drag, dt * 60);
      pt.vx *= dragPow;
      pt.vy *= dragPow;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.kind === 'ring') {
        pt.size += dt * 110;
      }
    }
  }

  private updateCallouts(dt: number): void {
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life -= dt;
      c.y += c.vy * dt;
      c.vy *= Math.pow(0.25, dt);
      if (c.life <= 0) this.callouts.splice(i, 1);
    }
  }

  private updateCamera(dt: number): void {
    const speedMag = Math.hypot(this.bvx, this.bvy);
    const airborne = !this.groundedRear && !this.groundedFront;
    const surf = this.world.sampleSurface(this.bx);
    const heightAboveGround = Math.max(0, surf.y - this.by);

    // Zoom out gracefully at high speed & big air so landing terrain stays in view!
    const speedZoom = Math.min(0.22, speedMag / 3400);
    const airZoom = Math.min(0.28, heightAboveGround / 920);
    const baseScale = this.viewW < 640 ? 0.78 : this.viewW < 960 ? 0.9 : 1.0;
    const targetZoom = baseScale * (1.02 - speedZoom - airZoom);
    this.camZoom += (targetZoom - this.camZoom) * Math.min(1, dt * 3.8);

    // Velocity look-ahead keeps ramps & upcoming crests readable
    const lookAheadX = Math.max(130, Math.min(310, this.bvx * 0.34));
    const targetX = this.bx + (this.state === 'TITLE_MENU' ? -150 : lookAheadX);
    const targetY =
      this.by -
      (this.state === 'TITLE_MENU' ? 92 : airborne ? 24 : 52) +
      Math.max(-70, Math.min(60, this.bvy * 0.08));

    this.camX += (targetX - this.camX) * Math.min(1, dt * 5.8);
    this.camY += (targetY - this.camY) * Math.min(1, dt * 4.8);
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    maxLife: number,
    size: number,
    color: string,
    gravity: number,
    drag: number,
    kind: Particle['kind']
  ): void {
    const pt = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    pt.active = true;
    pt.x = x;
    pt.y = y;
    pt.vx = vx;
    pt.vy = vy;
    pt.life = maxLife;
    pt.maxLife = maxLife;
    pt.size = size;
    pt.color = color;
    pt.gravity = gravity;
    pt.drag = drag;
    pt.kind = kind;
  }

  private spawnBurst(x: number, y: number, count: number, color: string, kind: Particle['kind'], speed = 200): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.8);
      this.spawnParticle(
        x,
        y,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd - 60,
        0.3 + Math.random() * 0.35,
        3.5 + Math.random() * 4,
        color,
        kind === 'spark' ? 320 : 220,
        0.93,
        kind
      );
    }
  }

  private spawnDustRing(x: number, y: number, count: number): void {
    const biome = sampleBiome(this.getCurrentAltitude());
    for (let i = 0; i < count; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      this.spawnParticle(
        x + dir * (12 + Math.random() * 18),
        y,
        dir * (80 + Math.random() * 180),
        -30 - Math.random() * 90,
        0.36 + Math.random() * 0.28,
        5 + Math.random() * 6,
        biome.soilTop,
        280,
        0.92,
        'dust'
      );
    }
    this.spawnParticle(x, y - 6, 0, 0, 0.28, 12, 'rgba(255,255,255,0.6)', 0, 1, 'ring');
  }

  private spawnConfetti(x: number, y: number, count: number): void {
    const colors = ['#FDE047', '#10B981', '#E63946', '#38BDF8', '#FFFFFF'];
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * 0.9 + Math.random() * Math.PI * 0.8;
      const spd = 160 + Math.random() * 240;
      this.spawnParticle(
        x,
        y,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd - 80,
        0.55 + Math.random() * 0.45,
        4 + Math.random() * 3.5,
        colors[i % colors.length],
        380,
        0.95,
        'confetti'
      );
    }
  }

  private spawnCallout(text: string, subtext: string | undefined, x: number, y: number, color: string, scale = 1): void {
    this.callouts.push({
      text,
      subtext,
      x,
      y,
      vy: -78,
      life: 1.25,
      maxLife: 1.25,
      color,
      scale,
    });
    if (this.callouts.length > 6) this.callouts.shift();
  }

  private getCurrentAltitude(): number {
    return Math.max(0, Math.round((START_GROUND_Y - this.by) / PIXELS_PER_METER));
  }

  private emitHud(): void {
    const alt = this.getCurrentAltitude();
    const speedKmh = Math.round(Math.hypot(this.bvx, this.bvy) * 0.14);
    const airborne = !this.groundedRear && !this.groundedFront;
    this.onHudUpdate({
      score: this.score,
      altitude: alt,
      peakAltitude: this.peakAltitude,
      distance: this.maxDistance,
      speedKmh,
      fuel: (this.fuel / this.preset.fuelCapacity) * 100,
      boost: (this.boost / this.preset.boostCapacity) * 100,
      flips: this.totalRunFlips,
      coins: this.coins,
      comboCount: this.comboCount,
      airborne,
      currentAirTime: airborne ? Math.max(0, this.worldTime - this.airStartTime) : 0,
      biomeName: sampleBiome(alt).name,
      boostActive: this.boostActive || this.boostPadTimer > 0,
      lowFuel: this.fuel < 26,
    });
  }

  // ==================== RENDERING ====================

  private render(): void {
    const ctx = this.ctx;
    const w = this.viewW;
    const h = this.viewH;
    const curAlt = this.getCurrentAltitude();
    const biome = sampleBiome(curAlt);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Dynamic Alpine Sky Gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, biome.skyTop);
    skyGrad.addColorStop(0.56, biome.skyMid);
    skyGrad.addColorStop(1, biome.skyHorizon);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. Stars fading in at extreme summit altitudes
    if (curAlt > 130) {
      const starAlpha = Math.min(0.85, (curAlt - 130) / 140);
      ctx.fillStyle = `rgba(255, 255, 255, ${starAlpha})`;
      for (let i = 0; i < 42; i++) {
        const sx = ((i * 197.3 + this.camX * -0.008) % w + w) % w;
        const sy = ((i * 73.1) % (h * 0.52));
        const r = (i % 3 === 0 ? 1.8 : 1.1) * (0.7 + 0.3 * Math.sin(this.worldTime * 2 + i));
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Sun Disc & Soft Golden Rays
    const sunX = w * 0.76 - Math.min(90, curAlt * 0.25);
    const sunY = h * 0.23 + Math.min(90, curAlt * 0.15);
    const glowGrad = ctx.createRadialGradient(sunX, sunY, 18, sunX, sunY, 210);
    glowGrad.addColorStop(0, biome.sunGlow);
    glowGrad.addColorStop(1, 'rgba(255, 224, 150, 0)');
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 210, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = biome.sunColor;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 44, 0, Math.PI * 2);
    ctx.fill();

    // 4. Parallax Cloud Deck (higher drift as you climb!)
    this.renderClouds(ctx, w, h, biome.cloudColor, biome.cloudShade, 0.04, 0.24, 1.0);

    // 5. Three Parallax Mountain Layers
    this.renderMountainLayer(ctx, w, h, biome.farMtn, 0.06, 0.62, 130, 0.0022, 1.1, curAlt > 120);
    this.renderMountainLayer(ctx, w, h, biome.midMtn, 0.13, 0.72, 105, 0.0033, 2.7, curAlt > 150);
    this.renderClouds(ctx, w, h, biome.cloudColor, biome.cloudShade, 0.16, 0.66, 0.75);
    this.renderMountainLayer(ctx, w, h, biome.nearMtn, 0.24, 0.84, 78, 0.0046, 4.3, false);

    // 6. World Space Camera Transform
    const shakeX = (Math.random() - 0.5) * this.shakeMag * 1.8;
    const shakeY = (Math.random() - 0.5) * this.shakeMag * 1.8;

    ctx.save();
    ctx.translate(w * 0.5 + shakeX, h * 0.54 + shakeY);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    const viewHalfW = w / (2 * this.camZoom) + 180;
    const minX = this.camX - viewHalfW;
    const maxX = this.camX + viewHalfW;

    // 6a. Personal Best Altitude Horizon Marker (when running near best!)
    if (this.stats.bestAltitude > 12 && this.state === 'PLAYING') {
      const bestY = START_GROUND_Y - this.stats.bestAltitude * PIXELS_PER_METER;
      if (Math.abs(bestY - this.camY) < 700) {
        ctx.save();
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.45)';
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 10]);
        ctx.beginPath();
        ctx.moveTo(minX, bestY);
        ctx.lineTo(maxX, bestY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#FDE047';
        ctx.font = '700 13px "Barlow Condensed", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`BEST ALT ${this.stats.bestAltitude}m`, this.camX + viewHalfW - 210, bestY - 6);
        ctx.restore();
      }
    }

    // 6b. Background Environmental Props (behind bike)
    this.renderProps(ctx, minX, maxX, biome);

    // 6c. Wooden Sky Ramps (behind bike deck lip, truss supports)
    this.renderRamps(ctx, minX, maxX);

    // 6d. Foreground Mountain Terrain & Strata
    this.renderTerrain(ctx, minX, maxX, biome);

    // 6e. Boost Pads painted along ramp decks
    this.renderBoostPads(ctx, minX, maxX);

    // 6f. Slipstream / Boost Trail
    if (this.trailPoints.length > 2) {
      for (let i = 1; i < this.trailPoints.length; i++) {
        const prev = this.trailPoints[i - 1];
        const cur = this.trailPoints[i];
        ctx.strokeStyle = this.boostActive
          ? `rgba(253, 224, 71, ${cur.alpha * 0.55})`
          : `rgba(255, 255, 255, ${cur.alpha * 0.45})`;
        ctx.lineWidth = (i / this.trailPoints.length) * (this.boostActive ? 12 : 6);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(cur.x, cur.y);
        ctx.stroke();
      }
    }

    // 6g. Pickups (coins, fuel cans, nitro tanks)
    this.renderPickups(ctx, minX, maxX);

    // 6h. Ground Contact Shadow under bike
    this.renderBikeShadow(ctx);

    // 6i. Particles behind bike (dust, exhaust)
    this.renderParticles(ctx, 'dust');
    this.renderParticles(ctx, 'smoke');

    // 6j. The Stunt Bike & Articulated Rider
    this.renderBike(ctx);

    // 6k. Foreground Particles (flames, sparks, confetti, rings)
    this.renderParticles(ctx, 'flame');
    this.renderParticles(ctx, 'spark');
    this.renderParticles(ctx, 'confetti');
    this.renderParticles(ctx, 'ring');

    // 6l. Floating World Callouts
    this.renderCallouts(ctx);

    ctx.restore();

    // 7. Speed / Boost Screen Windlines
    const speedMag = Math.hypot(this.bvx, this.bvy);
    if ((this.boostActive || speedMag > 690) && this.state === 'PLAYING') {
      const intensity = this.boostActive ? 0.34 : Math.min(0.24, (speedMag - 690) / 800);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 255, 255, ${intensity})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const ly = ((i * 89.3 + this.worldTime * 400) % h);
        const side = i % 2 === 0 ? 0 : w;
        const len = 55 + ((i * 37) % 90);
        const dir = i % 2 === 0 ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(side, ly);
        ctx.lineTo(side + dir * len, ly);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8. Impact White Flash
    if (this.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 245, 225, ${this.flashAlpha})`;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }

  private renderClouds(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    color: string,
    shade: string,
    parallax: number,
    bandYRatio: number,
    scale: number
  ): void {
    ctx.save();
    const wrapW = w + 420;
    const altShift = (this.camY - START_GROUND_Y) * parallax * 0.25;
    for (let i = 0; i < 6; i++) {
      const baseX = i * (wrapW / 6) + 90;
      const x = (((baseX - this.camX * parallax - this.worldTime * (6 + i * 1.4)) % wrapW) + wrapW) % wrapW - 210;
      const y = h * bandYRatio + ((i * 47) % 78) - 32 - altShift;
      const s = (0.78 + (i % 3) * 0.26) * scale;

      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.ellipse(x, y + 8 * s, 68 * s, 18 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, 64 * s, 21 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(x - 28 * s, y + 3 * s, 38 * s, 17 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 26 * s, y + 2 * s, 40 * s, 19 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(x - 4 * s, y - 12 * s, 32 * s, 19 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private renderMountainLayer(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    color: string,
    parallax: number,
    baseYRatio: number,
    amp: number,
    freq: number,
    phase: number,
    snowCaps: boolean
  ): void {
    const baseY = h * baseYRatio + Math.min(80, Math.max(-70, (START_GROUND_Y - this.camY) * parallax * 0.35));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h + 20);
    const step = 28;
    const pts: Array<{ x: number; y: number }> = [];
    for (let sx = 0; sx <= w + step; sx += step) {
      const wx = sx + this.camX * parallax;
      const ridge =
        Math.sin(wx * freq + phase) * amp * 0.58 +
        Math.sin(wx * freq * 2.15 + phase * 1.9) * amp * 0.28 +
        Math.abs(Math.sin(wx * freq * 0.65 + phase * 0.7)) * -amp * 0.35;
      const y = baseY + ridge;
      pts.push({ x: sx, y });
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(w + 20, h + 20);
    ctx.closePath();
    ctx.fill();

    if (snowCaps) {
      ctx.strokeStyle = 'rgba(240, 248, 255, 0.42)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y + 2);
        else ctx.lineTo(pts[i].x, pts[i].y + 2);
      }
      ctx.stroke();
    }
  }

  private renderTerrain(ctx: CanvasRenderingContext2D, minX: number, maxX: number, biome: ReturnType<typeof sampleBiome>): void {
    const step = 16;
    const startX = Math.floor(minX / step) * step;
    const endX = Math.ceil(maxX / step) * step;
    const bottomY = this.camY + this.viewH / this.camZoom + 480;

    const topPts: Array<{ x: number; y: number }> = [];
    for (let x = startX; x <= endX; x += step) {
      topPts.push({ x, y: this.world.getGroundY(x) });
    }

    // Main soil body with vertical depth gradient
    const gGrad = ctx.createLinearGradient(0, this.camY - 80, 0, bottomY);
    gGrad.addColorStop(0, biome.soilTop);
    gGrad.addColorStop(0.28, biome.soilBody);
    gGrad.addColorStop(1, biome.soilDeep);
    ctx.fillStyle = gGrad;

    ctx.beginPath();
    ctx.moveTo(topPts[0].x, bottomY);
    for (const p of topPts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(topPts[topPts.length - 1].x, bottomY);
    ctx.closePath();
    ctx.fill();

    // Secondary darker rock stratum layer
    ctx.fillStyle = biome.soilEdge;
    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y + 34);
    for (let i = 1; i < topPts.length; i++) {
      const p = topPts[i];
      ctx.lineTo(p.x, p.y + 34 + Math.sin(p.x * 0.017) * 8);
    }
    for (let i = topPts.length - 1; i >= 0; i--) {
      const p = topPts[i];
      ctx.lineTo(p.x, p.y + 72 + Math.cos(p.x * 0.013) * 10);
    }
    ctx.closePath();
    ctx.fill();

    // Crisp grass / snow turf cap
    ctx.strokeStyle = biome.grassTop;
    ctx.lineWidth = 14;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < topPts.length; i++) {
      if (i === 0) ctx.moveTo(topPts[i].x, topPts[i].y + 5);
      else ctx.lineTo(topPts[i].x, topPts[i].y + 5);
    }
    ctx.stroke();

    // Sunlit top edge highlight
    ctx.strokeStyle = biome.grassHighlight;
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i < topPts.length; i++) {
      if (i === 0) ctx.moveTo(topPts[i].x, topPts[i].y + 1);
      else ctx.lineTo(topPts[i].x, topPts[i].y + 1);
    }
    ctx.stroke();

    // Subtle crisp ink contour separating ridge from sky
    ctx.strokeStyle = 'rgba(20, 26, 29, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < topPts.length; i++) {
      if (i === 0) ctx.moveTo(topPts[i].x, topPts[i].y);
      else ctx.lineTo(topPts[i].x, topPts[i].y);
    }
    ctx.stroke();

    // Subtle repeating stone flecks inside soil for rich tactile scale
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    const rockStep = 90;
    const rxStart = Math.floor(minX / rockStep) * rockStep;
    for (let x = rxStart; x <= maxX; x += rockStep) {
      const gy = this.world.getGroundY(x);
      const off = ((Math.abs(Math.sin(x * 0.137)) * 110) | 0) + 28;
      ctx.beginPath();
      ctx.ellipse(x + 12, gy + off, 8, 4, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderRamps(ctx: CanvasRenderingContext2D, minX: number, maxX: number): void {
    for (const r of this.world.ramps) {
      if (r.endX < minX - 40 || r.startX > maxX + 40) continue;
      this.drawRamp(ctx, r);
    }
  }

  private drawRamp(ctx: CanvasRenderingContext2D, r: RampSegment): void {
    const segs = 16;
    const top: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= segs; i++) {
      const x = r.startX + ((r.endX - r.startX) * i) / segs;
      top.push({ x, y: this.world.getRampHeightAt(x, r) });
    }

    // Timber truss vertical stilts & X-braces down into ground
    ctx.strokeStyle = '#52321E';
    ctx.lineWidth = 7;
    const postStep = 4;
    for (let i = postStep; i <= segs; i += postStep) {
      const p = top[i];
      const gy = this.world.getGroundY(p.x) + 14;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + 8);
      ctx.lineTo(p.x, gy);
      ctx.stroke();

      // Diagonal truss brace to previous post
      if (i >= postStep * 2) {
        const prev = top[i - postStep];
        const prevGy = this.world.getGroundY(prev.x) + 14;
        ctx.strokeStyle = '#6E452A';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y + 12);
        ctx.lineTo(p.x, gy - 12);
        ctx.moveTo(p.x, p.y + 12);
        ctx.lineTo(prev.x, prevGy - 12);
        ctx.stroke();
        ctx.strokeStyle = '#52321E';
        ctx.lineWidth = 7;
      }
    }

    // Side dark wood thickness skirt
    ctx.fillStyle = '#5E3A24';
    ctx.beginPath();
    ctx.moveTo(top[0].x, top[0].y);
    for (const p of top) ctx.lineTo(p.x, p.y);
    for (let i = top.length - 1; i >= 0; i--) {
      ctx.lineTo(top[i].x, top[i].y + r.deckThickness);
    }
    ctx.closePath();
    ctx.fill();

    // Sunlit timber deck surface
    ctx.strokeStyle = '#C98A55';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < top.length; i++) {
      if (i === 0) ctx.moveTo(top[i].x, top[i].y + 2);
      else ctx.lineTo(top[i].x, top[i].y + 2);
    }
    ctx.stroke();

    // Bold painted launch chevrons & red lip stripe (telegraph!)
    const lip = top[top.length - 1];
    ctx.strokeStyle = '#E63946';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(top[top.length - 3].x, top[top.length - 3].y + 1);
    ctx.lineTo(lip.x, lip.y + 1);
    ctx.stroke();

    // Crisp dark top edge
    ctx.strokeStyle = '#1E140E';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < top.length; i++) {
      if (i === 0) ctx.moveTo(top[i].x, top[i].y);
      else ctx.lineTo(top[i].x, top[i].y);
    }
    ctx.stroke();

    // Pennant warning marker on ramp lip
    const flutter = Math.sin(this.worldTime * 8 + r.id) * 6;
    ctx.strokeStyle = '#2B1B12';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(lip.x - 4, lip.y);
    ctx.lineTo(lip.x - 4, lip.y - 34);
    ctx.stroke();
    ctx.fillStyle = r.style === 'truss' ? '#E63946' : '#F59E0B';
    ctx.beginPath();
    ctx.moveTo(lip.x - 4, lip.y - 34);
    ctx.lineTo(lip.x + 22, lip.y - 26 + flutter * 0.5);
    ctx.lineTo(lip.x - 4, lip.y - 18);
    ctx.closePath();
    ctx.fill();
  }

  private renderBoostPads(ctx: CanvasRenderingContext2D, minX: number, maxX: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(this.worldTime * 10);
    for (const pad of this.world.boostPads) {
      if (pad.endX < minX || pad.startX > maxX) continue;
      const count = 4;
      for (let i = 0; i < count; i++) {
        const px = pad.startX + ((pad.endX - pad.startX) * (i + 0.5)) / count;
        const surf = this.world.sampleSurface(px);
        const ang = Math.atan(surf.slope);
        ctx.save();
        ctx.translate(px, surf.y - 3);
        ctx.rotate(ang);
        ctx.strokeStyle = i % 2 === 0 ? `rgba(253, 224, 71, ${0.7 + pulse * 0.3})` : `rgba(56, 189, 248, ${0.7 + pulse * 0.3})`;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-7, -7);
        ctx.lineTo(5, 0);
        ctx.lineTo(-7, 7);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private renderProps(ctx: CanvasRenderingContext2D, minX: number, maxX: number, biome: ReturnType<typeof sampleBiome>): void {
    for (const p of this.world.props) {
      if (p.x < minX - 60 || p.x > maxX + 60) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.scale(p.scale, p.scale);

      if (p.kind === 'pine' || p.kind === 'spruce') {
        // Trunk
        ctx.fillStyle = '#472E1E';
        ctx.fillRect(-5, -24, 10, 28);
        // Layered foliage tiers
        const tiers = p.kind === 'pine' ? 3 : 4;
        for (let t = 0; t < tiers; t++) {
          const w = 30 - t * 6;
          const baseY = -18 - t * 18;
          ctx.fillStyle = t % 2 === 0 ? biome.treeDark : biome.treeLight;
          ctx.beginPath();
          ctx.moveTo(-w, baseY);
          ctx.lineTo(0, baseY - 32);
          ctx.lineTo(w, baseY);
          ctx.closePath();
          ctx.fill();
        }
      } else if (p.kind === 'rock') {
        ctx.fillStyle = biome.rockShade;
        ctx.beginPath();
        ctx.moveTo(-22, 6);
        ctx.lineTo(-16, -12);
        ctx.lineTo(4, -18);
        ctx.lineTo(20, -6);
        ctx.lineTo(24, 6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = biome.rockColor;
        ctx.beginPath();
        ctx.moveTo(-16, -12);
        ctx.lineTo(4, -18);
        ctx.lineTo(14, -8);
        ctx.lineTo(-6, -2);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'flag') {
        const wave = Math.sin(this.worldTime * 9 + p.id) * 5;
        ctx.strokeStyle = '#2B221E';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, 2);
        ctx.lineTo(0, -48);
        ctx.stroke();
        ctx.fillStyle = p.variant === 1 ? '#E63946' : '#F59E0B';
        ctx.beginPath();
        ctx.moveTo(0, -48);
        ctx.lineTo(30, -39 + wave);
        ctx.lineTo(0, -28);
        ctx.closePath();
        ctx.fill();
        // Little upward ramp icon chevron
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(6, -34);
        ctx.lineTo(12, -41);
        ctx.lineTo(16, -35);
        ctx.stroke();
      } else if (p.kind === 'sign') {
        ctx.fillStyle = '#523420';
        ctx.fillRect(-3, -44, 6, 48);
        ctx.fillStyle = '#F8FAFC';
        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = 2.5;
        ctx.fillRect(-26, -56, 52, 24);
        ctx.strokeRect(-26, -56, 52, 24);
        ctx.fillStyle = '#1E293B';
        ctx.font = '800 14px "Barlow Condensed", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${p.variant}m`, 0, -39);
      } else if (p.kind === 'windsock') {
        const wave = Math.sin(this.worldTime * 7 + p.id) * 4;
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(0, 2);
        ctx.lineTo(0, -56);
        ctx.stroke();
        // Orange/white striped cone
        for (let s = 0; s < 3; s++) {
          ctx.fillStyle = s % 2 === 0 ? '#E63946' : '#F8FAFC';
          const sx = s * 10;
          ctx.beginPath();
          ctx.moveTo(sx, -55 + s * 1.4 + wave * (s * 0.25));
          ctx.lineTo(sx + 10, -53 + s * 1.4 + wave * ((s + 1) * 0.25));
          ctx.lineTo(sx + 10, -44 - s * 1 + wave * ((s + 1) * 0.25));
          ctx.lineTo(sx, -42 - s * 1 + wave * (s * 0.25));
          ctx.closePath();
          ctx.fill();
        }
      }

      ctx.restore();
    }
  }

  private renderPickups(ctx: CanvasRenderingContext2D, minX: number, maxX: number): void {
    for (const item of this.world.pickups) {
      if (item.collected || item.x < minX - 40 || item.x > maxX + 40) continue;
      const bob = Math.sin(this.worldTime * 4.5 + item.bobPhase) * 5;
      const x = item.x;
      const y = item.y + bob;

      ctx.save();
      ctx.translate(x, y);

      if (item.kind === 'coin') {
        const spinW = Math.max(0.28, Math.abs(Math.cos(this.worldTime * 3.8 + item.bobPhase)));
        ctx.fillStyle = 'rgba(253, 224, 71, 0.24)';
        ctx.beginPath();
        ctx.arc(0, 0, 17, 0, Math.PI * 2);
        ctx.fill();

        ctx.scale(spinW, 1);
        ctx.fillStyle = '#F59E0B';
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FEF08A';
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (item.kind === 'fuel') {
        // Subtle glow halo
        ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
        ctx.beginPath();
        ctx.arc(0, 0, 24, 0, Math.PI * 2);
        ctx.fill();

        // Jerrycan body
        ctx.fillStyle = '#DC2626';
        ctx.strokeStyle = '#141A1D';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-13, -15, 26, 30, 5);
        ctx.fill();
        ctx.stroke();

        // Handle cutout & nozzle
        ctx.fillStyle = '#991B1B';
        ctx.fillRect(-7, -11, 10, 5);
        ctx.fillStyle = '#FDE047';
        ctx.fillRect(6, -21, 5, 7);

        // White fuel cross / drop glyph
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(0, -1);
        ctx.quadraticCurveTo(6, 6, 0, 10);
        ctx.quadraticCurveTo(-6, 6, 0, -1);
        ctx.fill();
      } else if (item.kind === 'nitro') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.26)';
        ctx.beginPath();
        ctx.arc(0, 0, 23, 0, Math.PI * 2);
        ctx.fill();

        // Cylinder bottle
        ctx.fillStyle = '#0284C7';
        ctx.strokeStyle = '#141A1D';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-10, -16, 20, 32, 8);
        ctx.fill();
        ctx.stroke();

        // Lightning bolt
        ctx.fillStyle = '#FDE047';
        ctx.beginPath();
        ctx.moveTo(2, -9);
        ctx.lineTo(-4, 1);
        ctx.lineTo(1, 1);
        ctx.lineTo(-2, 9);
        ctx.lineTo(5, -2);
        ctx.lineTo(0, -2);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private renderBikeShadow(ctx: CanvasRenderingContext2D): void {
    const surf = this.world.sampleSurface(this.bx);
    const height = Math.max(0, surf.y - this.by - 32);
    const alpha = Math.max(0.06, 0.36 - height * 0.0009);
    const rx = 44 + Math.min(34, height * 0.08);
    ctx.save();
    ctx.translate(this.bx, surf.y + 3);
    ctx.rotate(Math.atan(surf.slope));
    ctx.fillStyle = `rgba(10, 16, 20, ${alpha})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private renderBike(ctx: CanvasRenderingContext2D): void {
    const p = this.preset;
    const halfBase = p.wheelBase * 0.5;
    const rearExt = p.suspensionRest - Math.min(p.suspensionMaxCompress, this.compRear);
    const frontExt = p.suspensionRest - Math.min(p.suspensionMaxCompress, this.compFront);

    // Draw flowing scarf in world coordinates first (behind rider)
    if (!this.crashed && this.scarf.length > 1) {
      ctx.save();
      ctx.strokeStyle = p.scarfColor;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(this.scarf[0].x, this.scarf[0].y);
      for (let i = 1; i < this.scarf.length; i++) {
        ctx.lineTo(this.scarf[i].x, this.scarf[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(this.bx, this.by);
    ctx.rotate(this.bAngle);

    // 1. Exhaust pipe
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, 6);
    ctx.lineTo(-22, -2);
    ctx.lineTo(-34, -8);
    ctx.stroke();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-22, -2);
    ctx.lineTo(-35, -8.5);
    ctx.stroke();

    // 2. Rear Swingarm + Coil Shock
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-6, 4);
    ctx.lineTo(-halfBase, rearExt);
    ctx.stroke();

    // Spring coil indicator
    ctx.strokeStyle = p.accentColor === '#141A1D' ? '#E63946' : '#FDE047';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-12, -8);
    ctx.lineTo(-halfBase * 0.72, rearExt * 0.72);
    ctx.stroke();

    // 3. Front Telescoping Fork
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(18, -16);
    ctx.lineTo(halfBase, frontExt);
    ctx.stroke();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(18, -16);
    ctx.lineTo(18 + (halfBase - 18) * 0.45, -16 + (frontExt + 16) * 0.45);
    ctx.stroke();

    // 4. Both Spinning Knobby Wheels
    this.drawWheel(ctx, -halfBase, rearExt, p.wheelRadius, this.wheelRotRear, p.frameColor);
    this.drawWheel(ctx, halfBase, frontExt, p.wheelRadius, this.wheelRotFront, p.frameColor);

    // 5. Bike Body Frame, Tank & Fenders
    // Rear fender
    ctx.strokeStyle = p.frameColor;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-12, -10);
    ctx.quadraticCurveTo(-28, -14, -40, -10);
    ctx.stroke();

    // Front mudguard fender
    ctx.beginPath();
    ctx.moveTo(19, -12);
    ctx.quadraticCurveTo(34, -14, 42, -5);
    ctx.stroke();

    // Main engine block
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-14, -4, 24, 15, 4);
    ctx.fill();
    ctx.stroke();

    // Fuel tank & fairing
    ctx.fillStyle = p.frameColor;
    ctx.strokeStyle = '#141A1D';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-18, -9);
    ctx.lineTo(4, -22);
    ctx.lineTo(22, -14);
    ctx.lineTo(10, -2);
    ctx.lineTo(-10, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Side accent stripe
    ctx.fillStyle = p.accentColor;
    ctx.beginPath();
    ctx.moveTo(-2, -17);
    ctx.lineTo(14, -13);
    ctx.lineTo(8, -8);
    ctx.lineTo(-6, -11);
    ctx.closePath();
    ctx.fill();

    // Seat
    ctx.fillStyle = '#141A1D';
    ctx.beginPath();
    ctx.moveTo(-28, -12);
    ctx.quadraticCurveTo(-12, -10, -1, -18);
    ctx.lineTo(-4, -12);
    ctx.lineTo(-26, -7);
    ctx.closePath();
    ctx.fill();

    // Handlebar & grips
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(17, -18);
    ctx.lineTo(13, -31);
    ctx.lineTo(7, -32);
    ctx.stroke();

    // Headlight cone glow
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.arc(24, -16, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // 6. Articulated Rider (attached unless crashed!)
    if (!this.crashed) {
      const leanOffset = this.riderLeanVisual * 13;
      const hipX = -10 + leanOffset * 0.25;
      const hipY = -17;
      const shoulderX = -4 + leanOffset;
      const shoulderY = -42 + Math.abs(leanOffset) * 0.12;
      const headX = shoulderX + 4 + leanOffset * 0.25;
      const headY = shoulderY - 12;

      // Leg & boot on footpeg
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 8.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(hipX, hipY);
      ctx.lineTo(hipX + 14, hipY + 8);
      ctx.lineTo(-2, 4);
      ctx.stroke();

      // Torso jacket
      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(hipX, hipY);
      ctx.lineTo(shoulderX, shoulderY);
      ctx.stroke();

      ctx.strokeStyle = p.frameColor;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(hipX + 2, hipY - 3);
      ctx.lineTo(shoulderX + 2, shoulderY + 3);
      ctx.stroke();

      // Arm gripping handlebar
      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY + 2);
      ctx.lineTo(10, -31);
      ctx.stroke();

      // Motocross Helmet
      ctx.save();
      ctx.translate(headX, headY);
      ctx.rotate(this.riderLeanVisual * 0.22);
      ctx.fillStyle = p.helmetColor;
      ctx.strokeStyle = '#141A1D';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Peak visor
      ctx.fillStyle = '#141A1D';
      ctx.beginPath();
      ctx.moveTo(5, -6);
      ctx.lineTo(17, -4);
      ctx.lineTo(8, -1);
      ctx.closePath();
      ctx.fill();
      // Tinted goggles
      ctx.fillStyle = '#0EA5E9';
      ctx.beginPath();
      ctx.roundRect(1, -4, 9.5, 6, 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    // Draw flying helmet on crash
    if (this.crashed && this.crashReason === 'crash') {
      ctx.save();
      ctx.translate(this.helmetX, this.helmetY);
      ctx.rotate(this.helmetAngle);
      ctx.fillStyle = p.helmetColor;
      ctx.strokeStyle = '#141A1D';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0EA5E9';
      ctx.fillRect(2, -4, 8, 5);
      ctx.restore();
    }
  }

  private drawWheel(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    rot: number,
    accent: string
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);

    // Knobby tread teeth
    ctx.fillStyle = '#141A1D';
    const knobs = 12;
    for (let i = 0; i < knobs; i++) {
      const a = (i / knobs) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.fillRect(-3, -radius - 2.2, 6, 4.5);
      ctx.restore();
    }

    // Main tire rubber
    ctx.fillStyle = '#1C2228';
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    // Rim inner cavity
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.62, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.5, 0, Math.PI * 2);
    ctx.fill();

    // Spokes so spin speed is vividly readable!
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * radius * 0.52, Math.sin(a) * radius * 0.52);
      ctx.stroke();
    }

    // Center hub
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private renderParticles(ctx: CanvasRenderingContext2D, filterKind: Particle['kind']): void {
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      if (!pt.active || pt.kind !== filterKind) continue;
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.kind === 'ring') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3 * alpha;
        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y, pt.size * 1.4, pt.size * 0.45, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pt.kind === 'confetti') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.life * 10);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.size * 0.6, -pt.size * 0.35, pt.size * 1.2, pt.size * 0.7);
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private renderCallouts(ctx: CanvasRenderingContext2D): void {
    for (const c of this.callouts) {
      const t = c.life / c.maxLife;
      const pop = t > 0.85 ? 1 + (1 - t) * 1.2 : 1;
      const alpha = Math.min(1, t * 1.7);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale * pop, c.scale * pop);
      ctx.textAlign = 'center';

      ctx.font = 'italic 800 28px "Barlow Condensed", sans-serif';
      ctx.strokeStyle = 'rgba(10, 18, 26, 0.88)';
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);

      if (c.subtext) {
        ctx.font = '700 14px "DM Sans", sans-serif';
        ctx.lineWidth = 3.5;
        ctx.strokeText(c.subtext, 0, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(c.subtext, 0, 18);
      }
      ctx.restore();
    }
  }
}
