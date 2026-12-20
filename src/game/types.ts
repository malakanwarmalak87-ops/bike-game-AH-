export type GameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type BikePresetId = 'trail' | 'stunt' | 'turbo';

export type EndReason = 'crash' | 'fuel';

export interface BikePreset {
  id: BikePresetId;
  name: string;
  tagline: string;
  frameColor: string;
  accentColor: string;
  helmetColor: string;
  scarfColor: string;
  wheelRadius: number;
  wheelBase: number;
  chassisMass: number;
  engineForce: number;
  brakeForce: number;
  maxSpeed: number;
  airTorque: number;
  groundTorque: number;
  springStiffness: number;
  springDamping: number;
  suspensionRest: number;
  suspensionMaxCompress: number;
  fuelCapacity: number;
  fuelBurnRate: number;
  boostCapacity: number;
  boostForce: number;
  boostBurnRate: number;
  statSpeed: number;
  statFlip: number;
  statGrip: number;
}

export interface PersistentStats {
  bestScore: number;
  bestAltitude: number;
  bestDistance: number;
  totalFlips: number;
  selectedBike: BikePresetId;
  muted: boolean;
}

export interface HudSnapshot {
  score: number;
  altitude: number;
  peakAltitude: number;
  distance: number;
  speedKmh: number;
  fuel: number; // 0..100
  boost: number; // 0..100
  flips: number;
  coins: number;
  comboCount: number;
  airborne: boolean;
  currentAirTime: number;
  biomeName: string;
  boostActive: boolean;
  lowFuel: boolean;
}

export interface RunSummary {
  reason: EndReason;
  score: number;
  peakAltitude: number;
  distance: number;
  flips: number;
  coins: number;
  bestAirMeters: number;
  newBestScore: boolean;
  newBestAltitude: boolean;
  newBestDistance: boolean;
  biomeReached: string;
  bikeId: BikePresetId;
}

export interface ControlState {
  gas: boolean;
  brake: boolean;
  leanBack: boolean;
  leanForward: boolean;
  boost: boolean;
}

export interface RampSegment {
  id: number;
  startX: number;
  endX: number;
  startY: number;
  endY: number;
  curvePow: number; // > 1 for upward kick curve
  deckThickness: number;
  hasBoostPad: boolean;
  style: 'timber' | 'truss';
}

export interface BoostPad {
  id: number;
  startX: number;
  endX: number;
  triggeredAt: number;
}

export interface PickupItem {
  id: number;
  kind: 'coin' | 'fuel' | 'nitro';
  x: number;
  y: number;
  value: number;
  collected: boolean;
  bobPhase: number;
}

export interface PropItem {
  id: number;
  kind: 'pine' | 'spruce' | 'rock' | 'sign' | 'flag' | 'cabin' | 'windsock';
  x: number;
  y: number;
  scale: number;
  variant: number;
  angle: number;
}

export interface BiomePalette {
  id: string;
  name: string;
  minAlt: number;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  sunColor: string;
  sunGlow: string;
  cloudColor: string;
  cloudShade: string;
  farMtn: string;
  midMtn: string;
  nearMtn: string;
  soilTop: string;
  soilEdge: string;
  soilBody: string;
  soilDeep: string;
  grassTop: string;
  grassHighlight: string;
  treeDark: string;
  treeLight: string;
  rockColor: string;
  rockShade: string;
}
