/**
 * Coal preparation plant fed by a truck dump pocket over an underground feeder (SRS 16).
 *
 * Flow: haul trucks reverse to the dump pocket and tip through the grizzly into the receiving hopper.
 * A vibrating feeder under the hopper meters coal onto a belt that runs through a tunnel and up an
 * inclined gallery into the plant. The plant crushes, screens and washes the run-of-mine coal; clean
 * coal goes out on the stacker to the product stockpile. Washery rejects and grizzly oversize ride the
 * reject conveyors to a truck loadout silo (see valley.ts for the trucks and the valley fill); when the
 * silo is full they spill to the emergency refuse bin by the plant.
 */

export interface BeltParcel {
  /** Tonnes in this parcel. */
  t: number;
  /** Distance travelled along the belt from the feeder (m). */
  s: number;
}

export interface PlantState {
  /** Raw coal waiting in the receiving hopper (t). */
  hopperT: number;
  /** Coal on the feeder conveyor (tunnel + gallery). */
  belt: BeltParcel[];
  /** Coal inside the plant circuit (crush / screen / wash) waiting to come out (t). */
  circuitT: number;
  /** Clean coal on the product stockpile (t). */
  productT: number;
  /** Washery rejects and grizzly oversize rock on the refuse pile (t). */
  rejectT: number;
  /** Total raw coal received at the hopper (t). */
  receivedT: number;
  /** Total clean coal produced (t). */
  producedT: number;
  /** Feeder running (operator can stop it; it also stops itself when the plant is choked). */
  feederOn: boolean;
  /** Current feeder output (t/s), for the HUD and the renderer. */
  feedRate: number;
  /** Rejects riding the reject conveyors (plant to transfer tower to silo). */
  rejectBelt: BeltParcel[];
  /** Rejects held in the truck loadout silo (t). */
  siloT: number;
  /** Total rejects loaded out of the silo into trucks (t). */
  loadedOutT: number;
  /** Silo discharge gate open (a truck is being filled), for the renderer. Cleared by the world each step. */
  siloGate: boolean;
}

export const PLANT = {
  /** Live capacity of the below-grade receiving hopper (t). About five HT-60 loads. */
  hopperCapT: 160,
  /** Vibrating feeder rate at full stroke (t/s). */
  feederTps: 0.9,
  /** Feeder belt: tunnel under the pocket plus the inclined gallery into the crusher house (m). */
  beltLength: 52,
  /** Belt speed (m/s). */
  beltSpeed: 2.6,
  /** Tunnel portion of the belt measured from the feeder (m). */
  tunnelLength: 22,
  /** Plant throughput (t/s) and the surge it can hold before the feeder trips. */
  plantTps: 0.85,
  circuitCapT: 40,
  /** Wash plant yield: share of run-of-mine coal that comes out as clean product. */
  yield: 0.86,
  /** Price paid for clean coal ($/t). */
  pricePerT: 98,
  /**
   * Reject conveyors: from the plant to the transfer tower, then up to the top of the loadout silo (m).
   * The renderer lays the two flights out along this total length.
   */
  rejectBeltLength: 118,
  /** Truck loadout silo for washery rejects and grizzly oversize (t). About 30 DT-20 loads. */
  siloCapT: 900,
  /** Silo level at the start of a new game (left over from the previous shift). */
  siloStartT: 300,
  /** Discharge gate flow into a truck bed (t/s). */
  siloGateTps: 1.6,
  /** Bank density used to turn reject tonnes into bed / dump volume (t/m3). */
  rejectDensity: 2.4,
};

export const newPlant = (): PlantState => ({
  hopperT: 0,
  belt: [],
  circuitT: 0,
  productT: 0,
  rejectT: 0,
  receivedT: 0,
  producedT: 0,
  feederOn: true,
  feedRate: 0,
  rejectBelt: [],
  siloT: PLANT.siloStartT,
  loadedOutT: 0,
  siloGate: false,
});

/** Space left in the hopper (t). */
export const hopperRoom = (p: PlantState): number => Math.max(0, PLANT.hopperCapT - p.hopperT);

/** Coal on the belt (t). */
export const beltTonnes = (p: PlantState): number => p.belt.reduce((s, b) => s + b.t, 0);

/** Tip raw coal into the hopper. Returns the tonnes accepted; the rest overflows. */
export function receiveCoal(p: PlantState, tons: number): number {
  const take = Math.min(tons, hopperRoom(p));
  p.hopperT += take;
  p.receivedT += take;
  return take;
}

/** Rock that came in with a coal load is screened off on the grizzly and sent to the reject conveyor. */
export function receiveReject(p: PlantState, tons: number): void {
  loadRejectBelt(p, tons);
}

/** Put rejects on the tail of the reject conveyor. */
function loadRejectBelt(p: PlantState, tons: number): void {
  if (tons <= 0) return;
  const tail = p.rejectBelt[p.rejectBelt.length - 1];
  if (tail && tail.s < 0.8) tail.t += tons;
  else p.rejectBelt.push({ t: tons, s: 0 });
}

/** Rejects on the reject conveyors (t). */
export const rejectBeltTonnes = (p: PlantState): number => p.rejectBelt.reduce((s, b) => s + b.t, 0);

/** Room left in the loadout silo (t). */
export const siloRoom = (p: PlantState): number => Math.max(0, PLANT.siloCapT - p.siloT);

/** Draw up to `tons` out of the silo through the discharge gate. Returns what came out. */
export function drawSilo(p: PlantState, tons: number): number {
  const take = Math.max(0, Math.min(tons, p.siloT));
  p.siloT -= take;
  p.loadedOutT += take;
  return take;
}

/**
 * Advance the plant by dt seconds. Returns the clean coal produced this step (t) so the caller can
 * credit sales.
 */
export function stepPlant(p: PlantState, dt: number): number {
  // Feeder: meters coal off the bottom of the hopper. It trips when the plant surge is full.
  const choked = p.circuitT >= PLANT.circuitCapT;
  const rate = p.feederOn && !choked ? Math.min(PLANT.feederTps, p.hopperT / dt) : 0;
  const fed = rate * dt;
  p.feedRate = rate;
  p.hopperT -= fed;
  if (p.hopperT < 1e-9) p.hopperT = 0;
  // Belt: move every parcel, then load the new one at the tail.
  const ds = PLANT.beltSpeed * dt;
  let arrived = 0;
  for (const b of p.belt) b.s += ds;
  while (p.belt.length && p.belt[0]!.s >= PLANT.beltLength) arrived += p.belt.shift()!.t;
  if (fed > 0) {
    const tail = p.belt[p.belt.length - 1];
    if (tail && tail.s < 0.8) tail.t += fed;
    else p.belt.push({ t: fed, s: 0 });
  }
  p.circuitT += arrived;
  // Plant circuit: crush, screen, wash. Clean coal to product, the rest to refuse.
  const processed = Math.min(p.circuitT, PLANT.plantTps * dt);
  p.circuitT -= processed;
  const clean = processed * PLANT.yield;
  p.productT += clean;
  p.producedT += clean;
  loadRejectBelt(p, processed - clean);
  // Reject conveyors run to the top of the silo. When the silo is full the head chute diverts to the
  // emergency refuse bin by the plant, so the plant never has to stop for a missing truck.
  for (const b of p.rejectBelt) b.s += ds;
  while (p.rejectBelt.length && p.rejectBelt[0]!.s >= PLANT.rejectBeltLength) {
    const t = p.rejectBelt.shift()!.t;
    const into = Math.min(t, siloRoom(p));
    p.siloT += into;
    p.rejectT += t - into;
  }
  return clean;
}

/** Plain-data copy for saves. */
export const savePlant = (p: PlantState): PlantState => ({ ...p, belt: p.belt.map((b) => ({ ...b })), rejectBelt: p.rejectBelt.map((b) => ({ ...b })) });

export function loadPlant(p: PlantState, s: Partial<PlantState> | undefined): void {
  Object.assign(p, newPlant(), s ?? {});
  p.belt = (s?.belt ?? []).map((b) => ({ t: b.t, s: b.s }));
  p.rejectBelt = (s?.rejectBelt ?? []).map((b) => ({ t: b.t, s: b.s }));
}
