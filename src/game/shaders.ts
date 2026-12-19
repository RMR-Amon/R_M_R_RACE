/**
 * Shaders are compiled by the driver of the graphics chip, in the background, when they are asked for
 * early enough. The page only stands still when it needs one that is not finished, or when it asks for
 * the first time what is inside a finished one while the chip still has a lot to draw. Both happen here,
 * at moments that nobody notices.
 */
import * as THREE from 'three';
import type { Steps } from './world/steps';

/** they are waited for this long at most (ms): the rest is ready when it is first needed */
const WAIT = 6000;

/** a shader program of three.js (its type descriptions do not know isReady) */
type Program = { isReady(): boolean; getUniforms(): unknown; getAttributes(): unknown };

/** the programs three.js made for these materials (one on different kinds of things has several) */
function programsOf(r: THREE.WebGLRenderer, materials: Iterable<THREE.Material>): Program[] {
  const all = new Set<Program>();
  for (const m of materials) (r.properties.get(m) as { programs?: Map<string, Program> }).programs?.forEach((p) => all.add(p));
  return [...all];
}

/**
 * Compiles every shader of `what` for the kind of picture that is drawn into at the moment; done when they
 * are ready. `scene`: where the things will be drawn, when they are not in it yet (its lights count).
 * Only the shaders of `what` are waited for: others still being made (see `headStart` in engine.ts) do not
 * hold it up.
 */
export function compiled(r: THREE.WebGLRenderer, what: THREE.Object3D, camera: THREE.Camera, scene?: THREE.Scene): Promise<void> {
  let left = programsOf(r, r.compile(what, camera, scene));
  const end = performance.now() + WAIT;
  // questions about a shader are answered when the chip has done everything it was given before: a mark behind that
  const gl = r.getContext() as WebGL2RenderingContext;
  let mark: WebGLSync | null = null;
  return new Promise((on) => {
    const look = () => {
      left = left.filter((p) => !p.isReady());
      if (!left.length && !mark) {
        mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
      }
      const done = !left.length && (!mark || gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.UNSIGNALED);
      // (nobody is watching a page in the background, and its clock runs slowly)
      if (done || document.hidden || performance.now() > end) {
        if (mark) gl.deleteSync(mark);
        on();
      } else setTimeout(look, 10);
    };
    look();
  });
}

const holdsLight = (o: THREE.Object3D) => {
  let found = false;
  o.traverse((x) => (found ||= (x as THREE.Light).isLight === true));
  return found;
};

/**
 * Makes the programs of `what` a part of it at a time: making them is work for the page too (all of a race
 * take a weak device a sixth of a second). The chip finishes them in the background, `compiled` waits for that.
 * `what` is in `scene`; `target`: what will be drawn into.
 */
export function* compiling(r: THREE.WebGLRenderer, what: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene, target: THREE.WebGLRenderTarget | null): Steps {
  for (const part of [...what.children]) {
    // three.js counts the lights of the scene and those of the part: a light in the part (the sun is in the
    // world's) would count twice, and its things would get shaders for two suns that no picture ever uses.
    // Such a part goes thing by thing
    if (holdsLight(part)) {
      yield* compiling(r, part, camera, scene, target);
      continue;
    }
    const before = r.getRenderTarget();
    r.setRenderTarget(target);
    r.compile(part, camera, scene);
    r.setRenderTarget(before);
    yield;
  }
}

/**
 * The shaders of the shadows in `scene`: of what is solid, of people (they have bones) and of their hair
 * (see-through between the strands). three.js makes the materials for them itself, when it draws the first
 * ones; materials like them have the same shaders. (They have to stay: without any user a shader is thrown away.)
 */
export function shadowShader(r: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
  const before = r.getRenderTarget();
  const plain = new THREE.WebGLRenderTarget(1, 1);
  r.setRenderTarget(plain);
  const none = new THREE.BufferGeometry();
  const solid = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.BackSide });
  const hair = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide, map: new THREE.Texture(), alphaTest: 0.5 });
  const casters = new THREE.Group().add(new THREE.Mesh(none, solid), new THREE.SkinnedMesh(none, solid), new THREE.Mesh(none, hair));
  const done = compiled(r, casters, camera, scene);
  r.setRenderTarget(before);
  plain.dispose();
  return done;
}

/** asks every finished shader what it contains, one after the other (one still being made would hold up the page) */
export function* firstUse(r: THREE.WebGLRenderer): Steps {
  for (const p of [...(r.info.programs ?? [])] as unknown as Program[]) {
    if (!p.isReady()) continue;
    p.getUniforms();
    p.getAttributes();
    yield;
  }
}

/** the blur of three.js, made ahead of its first use. (Not a public part of it: should it ever be missing, only the head start is lost) */
function blurOf(pmrem: THREE.PMREMGenerator): THREE.Material | null {
  const g = pmrem as unknown as { _setSize?(size: number): void; _allocateTargets?(): THREE.WebGLRenderTarget; _blurMaterial?: THREE.Material | null };
  if (!g._setSize || !g._allocateTargets) return null;
  g._setSize(256);
  g._allocateTargets().dispose();
  return g._blurMaterial ?? null;
}

/**
 * Everything `pmrem.fromScene(room, …)` needs to make a picture of `room` that things can reflect; `also`:
 * more things to be drawn into pictures. Done when it can go ahead without waiting for a shader.
 */
export async function reflectionShaders(r: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator, room: THREE.Scene, also: THREE.Object3D[] = []): Promise<void> {
  const before = r.getRenderTarget();
  const plain = new THREE.WebGLRenderTarget(1, 1);
  const eye = new THREE.PerspectiveCamera();
  const box = new THREE.BoxGeometry();
  // (it fills the picture with a colour first, through a material like this one)
  const back = new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false });
  const blur = blurOf(pmrem);
  r.setRenderTarget(plain);
  const ready = [room, ...also, new THREE.Mesh(box, back), ...(blur ? [new THREE.Mesh(box, blur)] : [])].map((o) => compiled(r, o, eye));
  r.setRenderTarget(before);
  plain.dispose();
  await Promise.all(ready);
}
