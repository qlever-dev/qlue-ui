// The animation shown while a query is running: a forester plants a tree,
// sits down while it grows, gets up and walks on to plant the next one. The
// longer the query runs, the larger the forest.
//
// The scene is drawn into the `#resultsLoadingForest` SVG and is a pure
// function of the elapsed time, so there is no state that can get out of
// sync. The camera follows the forester, older trees leave to the left.

type Point = [number, number];

// The pose of the forester, relative to the point on the ground below the
// hips, with `y` pointing down. Knees and elbows follow by inverse kinematics.
interface Pose {
  hip: Point;
  lean: number; // Angle of the torso in radians, positive leans forward.
  footL: Point;
  footR: Point;
  handL: Point;
  handR: Point;
  spadeTip: Point;
  spadeEnd: Point;
}

interface Tree {
  x: number;
  height: number;
  kind: 'fir' | 'leaf';
  shade: number;
  plantedAt: number; // Seconds, negative for trees that stand from the start.
  element?: SVGGElement;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const GROUND_Y = 112;
const THIGH = 7;
const SHIN = 7;
const TORSO = 12;
const ARM = 6;
const HEAD_RADIUS = 3.6;
const HOLE_OFFSET = 12; // The forester digs this far in front of the feet.
const WALK_SPEED = 26; // Pixels per second.
const GROW_SECONDS = 4.8;
const SCALE = 1.15; // Of the whole scene.
const TREE_SHADES = ['text-green-600', 'text-green-700', 'text-green-500'];

// ── Key poses ────────────────────────────────────────────────────────────

const STAND: Pose = {
  hip: [0, -13.7],
  lean: 0.04,
  footL: [-2, 0],
  footR: [2, 0],
  handL: [-2.5, -14.5],
  handR: [4, -20],
  spadeTip: [-8, -35],
  spadeEnd: [4, -20],
};

function digPose(hip: Point, lean: number, spadeTip: Point, spadeEnd: Point): Pose {
  return {
    hip,
    lean,
    footL: [-4, 0],
    footR: [3, 0],
    handL: mix(spadeEnd, spadeTip, 0.08),
    handR: mix(spadeEnd, spadeTip, 0.5),
    spadeTip,
    spadeEnd,
  };
}
const DIG_UP = digPose([-1, -13.2], 0.3, [HOLE_OFFSET, -5], [2, -22]);
const DIG_DOWN = digPose([0, -12.2], 0.52, [HOLE_OFFSET, 4.5], [6, -14.5]);
const DIG_LIFT = digPose([-1.5, -13.2], 0.22, [HOLE_OFFSET + 3, -8], [0, -21]);

const SPADE_STUCK = { spadeTip: [-11, 4] as Point, spadeEnd: [-12.5, -16] as Point };
const PLANT: Pose = {
  hip: [-3, -7.5],
  lean: 0.85,
  footL: [-5, 0],
  footR: [2, 0],
  handL: [HOLE_OFFSET - 2.5, -4],
  handR: [HOLE_OFFSET - 0.5, -3],
  ...SPADE_STUCK,
};
const PLANT_PAT: Pose = {
  ...PLANT,
  handL: [HOLE_OFFSET - 2.5, -1.5],
  handR: [HOLE_OFFSET - 0.5, -1],
};
const HANGING = { handL: [-14.5, -13.5] as Point, handR: [-9.5, -13.5] as Point };
// Step back from the tree, to sit down at some distance from it.
const STEP_BACK: Pose = {
  hip: [-12, -12.8],
  lean: -0.04,
  footL: [-15.5, 0],
  footR: [-9.5, 0],
  ...HANGING,
  ...SPADE_STUCK,
};
const SIT: Pose = {
  hip: [-25, -2.2],
  lean: -0.22,
  footL: [-18.5, 0],
  footR: [-16.5, 0],
  handL: [-20, -7.5],
  handR: [-18.5, -8],
  ...SPADE_STUCK,
};
// Get up again and reach for the spade.
const RISE: Pose = {
  hip: [-17, -13],
  lean: 0.14,
  footL: [-19.5, 0],
  footR: [-15.5, 0],
  handL: [-18.5, -14],
  handR: SPADE_STUCK.spadeEnd,
  ...SPADE_STUCK,
};

// ── Timeline of one planting, without the walk to the next spot ──────────

// Each step blends from the pose of the previous step to `pose` in `seconds`.
const STEPS: { pose: Pose; seconds: number }[] = [
  { pose: DIG_UP, seconds: 0.35 },
  { pose: DIG_DOWN, seconds: 0.3 },
  { pose: DIG_LIFT, seconds: 0.4 },
  { pose: DIG_UP, seconds: 0.25 },
  { pose: DIG_DOWN, seconds: 0.3 },
  { pose: DIG_LIFT, seconds: 0.4 },
  { pose: PLANT, seconds: 0.55 },
  { pose: PLANT_PAT, seconds: 0.25 },
  { pose: PLANT, seconds: 0.25 },
  { pose: PLANT_PAT, seconds: 0.25 },
  { pose: STEP_BACK, seconds: 0.55 },
  { pose: SIT, seconds: 0.65 },
  { pose: SIT, seconds: 3.0 },
  { pose: RISE, seconds: 0.6 },
  { pose: STAND, seconds: 0.65 },
];
const PLANT_AT = STEPS.slice(0, 7).reduce((sum, step) => sum + step.seconds, 0);
const WORK_SECONDS = STEPS.reduce((sum, step) => sum + step.seconds, 0);

// ── Small helpers ────────────────────────────────────────────────────────

function mix(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function mixPose(a: Pose, b: Pose, t: number): Pose {
  return {
    hip: mix(a.hip, b.hip, t),
    lean: a.lean + (b.lean - a.lean) * t,
    footL: mix(a.footL, b.footL, t),
    footR: mix(a.footR, b.footR, t),
    handL: mix(a.handL, b.handL, t),
    handR: mix(a.handR, b.handR, t),
    spadeTip: mix(a.spadeTip, b.spadeTip, t),
    spadeEnd: mix(a.spadeEnd, b.spadeEnd, t),
  };
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

// A deterministic pseudo-random number in [0, 1) for the integer `n`.
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// The joint between `from` and `to` for two limb segments of the given
// lengths. Of the two solutions, take the one that scores higher.
function joint(
  from: Point,
  to: Point,
  first: number,
  second: number,
  score: (p: Point) => number
): Point {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.max(Math.hypot(dx, dy), 0.001);
  const distance = Math.min(length, first + second - 0.01);
  const along = (first * first - second * second + distance * distance) / (2 * distance);
  const across = Math.sqrt(Math.max(first * first - along * along, 0));
  const ux = dx / length;
  const uy = dy / length;
  const base: Point = [from[0] + ux * along, from[1] + uy * along];
  const one: Point = [base[0] - uy * across, base[1] + ux * across];
  const two: Point = [base[0] + uy * across, base[1] - ux * across];
  return score(one) >= score(two) ? one : two;
}

function create<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
  parent?: Element
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  parent?.appendChild(element);
  return element;
}

const fmt = (n: number) => n.toFixed(2);
const points = (...list: Point[]) => list.map((p) => `${fmt(p[0])},${fmt(p[1])}`).join(' ');

// ── Trees ────────────────────────────────────────────────────────────────

// The spot of the `i`-th tree. The forester starts at tree 0, the trees with a
// negative index stand from the start.
function treeAt(i: number): Tree {
  let x = HOLE_OFFSET;
  for (let k = 0; k < Math.abs(i); k++) {
    x += Math.sign(i) * (60 + 18 * hash((i > 0 ? k + 1 : -k) * 3 + 1));
  }
  return {
    x,
    height: 38 + 28 * hash(i * 7 + 2),
    kind: hash(i * 11 + 5) < 0.68 ? 'fir' : 'leaf',
    shade: Math.floor(hash(i * 13 + 3) * TREE_SHADES.length),
    plantedAt: i < 0 ? -1000 : 0,
  };
}

function drawTree(tree: Tree, parent: Element): SVGGElement {
  const h = tree.height;
  const group = create('g', { class: TREE_SHADES[tree.shade] }, parent);
  const trunk = { class: 'text-stone-500 dark:text-stone-500', stroke: 'currentColor' };
  if (tree.kind === 'fir') {
    create('line', { ...trunk, x1: 0, y1: 0, x2: 0, y2: -h * 0.2, 'stroke-width': 2.6 }, group);
    const tiers = [
      [-1, -0.56, 0.11],
      [-0.8, -0.34, 0.16],
      [-0.58, -0.13, 0.21],
    ];
    for (const [top, bottom, halfWidth] of tiers) {
      create(
        'polygon',
        {
          points: points([0, top * h], [halfWidth * h, bottom * h], [-halfWidth * h, bottom * h]),
          fill: 'currentColor',
          stroke: 'currentColor',
          'stroke-width': 2.5,
          'stroke-linejoin': 'round',
        },
        group
      );
    }
  } else {
    const crown = h * 0.8;
    create('line', { ...trunk, x1: 0, y1: 0, x2: 0, y2: -crown * 0.5, 'stroke-width': 3 }, group);
    for (const [cx, cy, r] of [
      [0, -0.7, 0.3],
      [-0.19, -0.56, 0.2],
      [0.19, -0.58, 0.21],
    ]) {
      create(
        'circle',
        { cx: cx * crown, cy: cy * crown, r: r * crown, fill: 'currentColor' },
        group
      );
    }
  }
  return group;
}

// ── The scene ────────────────────────────────────────────────────────────

let frame: number | undefined;

/** Starts the animation from the beginning. */
export function startForest(): void {
  stopForest();
  const svg = document.getElementById('resultsLoadingForest') as SVGSVGElement | null;
  if (!svg) return;
  svg.replaceChildren();

  // The layers from back to front.
  const world = create('g', {}, svg);
  const treeLayer = create('g', {}, world);
  const ground = create(
    'g',
    { class: 'text-neutral-300 dark:text-neutral-700', stroke: 'currentColor', fill: 'none' },
    world
  );
  const groundLine = create('line', { y1: 0.5, y2: 0.5, 'stroke-width': 1.5 }, ground);
  const tufts = create('path', { 'stroke-width': 1.2, 'stroke-linecap': 'round' }, ground);
  const figure = create(
    'g',
    {
      class: 'text-neutral-600 dark:text-neutral-300',
      stroke: 'currentColor',
      fill: 'none',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    world
  );
  const spade = create('g', { class: 'text-stone-500 dark:text-stone-400' }, figure);
  const spadeShaft = create('line', { stroke: 'currentColor', 'stroke-width': 1.4 }, spade);
  const spadeBlade = create(
    'line',
    { stroke: 'currentColor', 'stroke-width': 4.4, 'stroke-linecap': 'butt' },
    spade
  );
  const limb = { 'stroke-width': 2.8 };
  const legL = create('polyline', limb, figure);
  const armL = create('polyline', { 'stroke-width': 2.4 }, figure);
  const torso = create('line', { 'stroke-width': 3.4 }, figure);
  const legR = create('polyline', limb, figure);
  const armR = create('polyline', { 'stroke-width': 2.4 }, figure);
  const head = create('circle', { r: HEAD_RADIUS, fill: 'currentColor', stroke: 'none' }, figure);
  const hat = create('path', { fill: 'currentColor', stroke: 'none' }, figure);

  // The spots of the trees and the times at which the forester gets there.
  const trees = new Map<number, Tree>();
  const cycleStart = [0];
  const cycleEnd = (i: number) =>
    cycleStart[i] + WORK_SECONDS + (treeAt(i + 1).x - treeAt(i).x) / WALK_SPEED;

  // The pose and position of the forester at time `t`, and the index of the
  // tree they are working on.
  function forester(t: number): { pose: Pose; x: number; index: number } {
    while (cycleEnd(cycleStart.length - 1) <= t) cycleStart.push(cycleEnd(cycleStart.length - 1));
    let index = cycleStart.length - 1;
    while (cycleStart[index] > t) index--;
    const spot = treeAt(index).x - HOLE_OFFSET;
    let local = t - cycleStart[index];
    let previous = STAND;
    for (const step of STEPS) {
      if (local < step.seconds) {
        return {
          pose: mixPose(previous, step.pose, easeInOut(local / step.seconds)),
          x: spot,
          index,
        };
      }
      local -= step.seconds;
      previous = step.pose;
    }
    // Walk to the next spot, with the spade over the shoulder.
    const distance = local * WALK_SPEED;
    const total = treeAt(index + 1).x - treeAt(index).x;
    const swing =
      Math.sin((distance / 9) * Math.PI) * Math.min(1, distance / 4, (total - distance) / 4);
    const lift = Math.cos((distance / 9) * Math.PI);
    return {
      pose: {
        ...STAND,
        hip: [0, STAND.hip[1] + 0.7 * Math.abs(swing)],
        footL: [-4.5 * swing, -1.8 * Math.max(0, -lift) * Math.abs(swing)],
        footR: [4.5 * swing, -1.8 * Math.max(0, lift) * Math.abs(swing)],
        handL: [-2.5 + 3.5 * swing, -14.5],
      },
      x: spot + distance,
      index,
    };
  }

  function drawFigure(pose: Pose, t: number): void {
    const breath = 0.25 * Math.sin(t * 2.2);
    const hip = pose.hip;
    const direction: Point = [Math.sin(pose.lean), -Math.cos(pose.lean)];
    const shoulder: Point = [hip[0] + direction[0] * TORSO, hip[1] + direction[1] * TORSO + breath];
    const neck = HEAD_RADIUS + 1.4;
    const headAt: Point = [shoulder[0] + direction[0] * neck, shoulder[1] + direction[1] * neck];
    const knee = (p: Point) => p[0] - p[1];
    const elbow = (p: Point) => p[1] - 0.6 * p[0];
    legL.setAttribute('points', points(hip, joint(hip, pose.footL, THIGH, SHIN, knee), pose.footL));
    legR.setAttribute('points', points(hip, joint(hip, pose.footR, THIGH, SHIN, knee), pose.footR));
    armL.setAttribute(
      'points',
      points(shoulder, joint(shoulder, pose.handL, ARM, ARM, elbow), pose.handL)
    );
    armR.setAttribute(
      'points',
      points(shoulder, joint(shoulder, pose.handR, ARM, ARM, elbow), pose.handR)
    );
    for (const [name, p] of [
      ['1', hip],
      ['2', shoulder],
    ] as [string, Point][]) {
      torso.setAttribute(`x${name}`, fmt(p[0]));
      torso.setAttribute(`y${name}`, fmt(p[1]));
    }
    head.setAttribute('cx', fmt(headAt[0]));
    head.setAttribute('cy', fmt(headAt[1]));

    // A small hat: a brim and a crown on top of the head.
    const angle = (pose.lean * 180) / Math.PI;
    hat.setAttribute(
      'd',
      'M-5.2,-1.6 h10.4 v1.3 h-10.4 z M-3,-1.6 q0.4,-4.2 3,-4.2 q2.6,0 3,4.2 z'
    );
    hat.setAttribute(
      'transform',
      `translate(${fmt(headAt[0])} ${fmt(headAt[1])}) rotate(${fmt(angle)}) translate(0 ${-HEAD_RADIUS + 1.6})`
    );

    // The spade, with the part of the blade that is in the ground hidden.
    const bladeStart = mix(pose.spadeTip, pose.spadeEnd, 0.26);
    const visible = (p: Point, from: Point): Point =>
      p[1] <= 0 ? p : mix(from, p, from[1] >= 0 ? 0 : -from[1] / (p[1] - from[1]));
    const shaftEnd = visible(bladeStart, pose.spadeEnd);
    const tip = visible(pose.spadeTip, bladeStart);
    spadeShaft.setAttribute('x1', fmt(pose.spadeEnd[0]));
    spadeShaft.setAttribute('y1', fmt(pose.spadeEnd[1]));
    spadeShaft.setAttribute('x2', fmt(shaftEnd[0]));
    spadeShaft.setAttribute('y2', fmt(shaftEnd[1]));
    spadeBlade.setAttribute('x1', fmt(shaftEnd[0]));
    spadeBlade.setAttribute('y1', fmt(shaftEnd[1]));
    spadeBlade.setAttribute('x2', fmt(tip[0]));
    spadeBlade.setAttribute('y2', fmt(tip[1]));
    spadeBlade.setAttribute('visibility', bladeStart[1] >= 0 ? 'hidden' : 'visible');
  }

  let camera: number | undefined;
  let lastTime = 0;

  function render(t: number): void {
    const width = svg!.clientWidth / SCALE;
    if (width === 0) return;
    const { pose, x, index } = forester(t);

    // Let the camera follow the forester with a slight lag.
    const target = x + 4;
    camera =
      camera === undefined
        ? target
        : camera + (target - camera) * (1 - Math.exp(-(t - lastTime) * 2.5));
    lastTime = t;
    const left = camera - width * 0.6;
    world.setAttribute('transform', `translate(${fmt(-left * SCALE)} ${GROUND_Y}) scale(${SCALE})`);
    groundLine.setAttribute('x1', fmt(left));
    groundLine.setAttribute('x2', fmt(left + width));

    // Tufts of grass, so that the ground moves visibly when the forester walks.
    let d = '';
    for (let i = Math.floor(left / 31); i * 31 < left + width; i++) {
      const tuft = i * 31 + 20 * hash(i * 5 + 9);
      const size = 2.2 + 1.6 * hash(i * 17 + 4);
      d += `M${fmt(tuft - 1.6)},${fmt(-size * 0.8)} L${fmt(tuft)},0 L${fmt(tuft + 1.4)},${fmt(-size)} `;
    }
    tufts.setAttribute('d', d);

    // The trees: those that stand from the start and those planted so far.
    for (let i = index - 1; treeAt(i).x > left - 40; i--) {
      if (!trees.has(i)) trees.set(i, treeAt(i));
    }
    if (t - cycleStart[index] >= PLANT_AT && !trees.has(index)) {
      trees.set(index, { ...treeAt(index), plantedAt: cycleStart[index] + PLANT_AT });
    }
    for (const [i, tree] of trees) {
      if (tree.x < left - 40) {
        tree.element?.remove();
        trees.delete(i);
        continue;
      }
      tree.element ??= drawTree(tree, treeLayer);
      const grown = easeInOut(Math.min(1, (t - tree.plantedAt) / GROW_SECONDS));
      const scale = 0.1 + 0.9 * grown;
      tree.element.setAttribute('transform', `translate(${fmt(tree.x)} 0) scale(${fmt(scale)})`);
    }

    figure.setAttribute('transform', `translate(${fmt(x)} 0)`);
    drawFigure(pose, t);
  }

  // Without motion, show the forester at rest next to a young tree.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    render(PLANT_AT + 2.5);
    return;
  }
  const startedAt = performance.now();
  const tick = (now: number) => {
    render((now - startedAt) / 1000);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

/** Stops the animation. */
export function stopForest(): void {
  if (frame !== undefined) cancelAnimationFrame(frame);
  frame = undefined;
}
