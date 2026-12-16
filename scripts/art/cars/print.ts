/**
 * A short description of what a car looks like: its colours, its number, and for every material how many
 * triangles there are and how far they reach. When it differs from the one noted next to the car's
 * picture, the picture shows an older model.
 */
import type * as THREE from 'three';
import type { CarDef } from '../../../src/game/types.ts';
import { carParts } from '../../../src/game/cars/shape.ts';

export type Bins = [material: string, shape: THREE.BufferGeometry][];

/** the parts of a car by material; they can be taken out of `parts` only once */
export function binsOf(parts: ReturnType<typeof carParts>): Bins {
  const { kit } = parts.ctx;
  return kit.bins().flatMap((bin) => {
    const g = kit.geometry(bin);
    return g ? [[bin, g] as Bins[number]] : [];
  });
}

export function carPrint(def: CarDef, bins: Bins = binsOf(carParts(def, 'high'))): string {
  const rows = bins.map(([bin, g]) => {
    const p = g.attributes.position;
    let reach = 0;
    for (let i = 0; i < p.count; i++) reach += Math.abs(p.getX(i)) + p.getY(i) + Math.abs(p.getZ(i));
    // (mean to a centimetre: another JavaScript engine may round the last digits differently)
    return `${bin} ${p.count / 3} ${(reach / p.count).toFixed(2)}`;
  });
  return [def.color, def.accent, def.glow ?? '-', def.num, ...rows.sort()].join('; ');
}
