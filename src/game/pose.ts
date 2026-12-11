import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const normal = new THREE.Vector3();
const turn = new THREE.Quaternion();

/** how the ground climbs under something: metres up per metre towards +x and +z */
export interface Grade {
  gx: number;
  gz: number;
}

/** stands an object square on sloping ground, turned to `heading` */
export function pose(o: THREE.Object3D, g: Grade, heading: number) {
  normal.set(-g.gx, 1, -g.gz).normalize();
  o.quaternion.setFromUnitVectors(UP, normal).multiply(turn.setFromAxisAngle(UP, heading));
}
