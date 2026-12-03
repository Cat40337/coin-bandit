import { table } from "./fixtures";
import type { Piece, Team } from "../src/core/model";
import bed from "../src/arena/bed";
import physics from "../src/core/pusher";
import { test } from "node:test";
import assert from "node:assert/strict";
const { piece, FRONT, RAMP_START, MAX_STACK } = physics;

function simulate(state: Team, frames: number) {
  const awarded: Piece[] = [],
    stacked: Piece[] = [];
  for (let n = 0; n < frames; n++) {
    physics.step(
      state,
      1 / 60,
      (p, merged) => {
        if (merged) stacked.push(p);
      },
      (p) => awarded.push(p),
    );
  }
  return { awarded, stacked };
}

test("alternating courses share a hollow centre, which a falling coin can pass through", () => {
  const state = table();
  physics.raiseTower(state);
  const sectors = [...state.pieces],
    count = physics.RING_SIZE;
  const centre = {
    x: sectors.reduce((n, p) => n + p.x, 0) / count,
    y: sectors.reduce((n, p) => n + p.y, 0) / count,
  };
  const angle = (p: Piece, layer: number) => {
    const d = physics.layerOffset(p, layer);
    return Math.atan2((p.y + d.y - centre.y) / physics.DEPTH_SCALE, p.x + d.x - centre.x);
  };
  assert.equal(count, 6);
  for (const p of sectors) {
    const halfStep = angle(p, 1) - angle(p, 0);
    assert.ok(Math.abs(Math.cos(halfStep) - Math.cos(Math.PI / count)) < 1e-8);
    assert.equal(angle(p, 0), angle(p, 2));
  }
  simulate(state, 180);
  const coin = piece(centre.x, centre.y, false);
  coin.air = physics.TOWER_HEIGHT + 8;
  state.pieces.push(coin);
  simulate(state, 90);
  assert.equal(coin.air, 0);
  assert.ok(state.pieces.includes(coin));
  assert.ok(Math.hypot(coin.x - centre.x, coin.y - centre.y) < 0.01);
  assert.ok(sectors.every((p) => p.stack === physics.TOWER_LAYERS));
});

test("the exposed rim carries existing coins and catches another while rising, including across a reload", () => {
  const state = table();
  physics.raiseTower(state);
  const rim = state.pieces[0],
    startLayers = physics.TOWER_LAYERS;
  const offset = physics.layerOffset(rim, startLayers - 1);
  const resident = piece(rim.x + offset.x, rim.y + offset.y, false);
  state.pieces = [resident];
  physics.raiseTower(state);
  const sector = state.pieces.find((p) => p.ringSlot === 0);
  simulate(state, 60);
  assert.equal(sector.stack, startLayers + 1);
  assert.ok(Math.abs(sector.buried - (physics.TOWER_HEIGHT * 2) / 3) < 1e-8);
  const incoming = piece(resident.x, resident.y, false);
  incoming.air = physics.TOWER_HEIGHT + 5;
  state.pieces.push(incoming);
  simulate(state, 45);
  assert.equal(sector.stack, startLayers + 2);
  assert.ok(sector.buried > 0);
  const copy = JSON.parse(JSON.stringify(state));
  assert.deepEqual(simulate(copy, 75), simulate(state, 75));
  assert.deepEqual(copy, state);
  assert.ok(state.pieces.every((p) => !p.buried));
});

test("a coin pushed off the upper shelf can settle on the staggered rear rim mid-lift", () => {
  const state = table();
  state.time = 0.95;
  physics.raiseTower(state);
  simulate(state, 35);
  const rear = state.pieces[3];
  const top = physics.layerOffset(rear, physics.TOWER_LAYERS - 1);
  const incoming = piece(rear.x + top.x, physics.shelfEdge(state.time) + 0.8, true);
  incoming.vy = 24;
  state.pieces.push(incoming);
  simulate(state, 45);
  assert.equal(rear.stack, physics.TOWER_LAYERS + 1);
  assert.ok(rear.buried > 0);
});

test("loose coins from a tipping ring pay individually without duplicating any of its courses", () => {
  const state = table();
  physics.raiseTower(state);
  simulate(state, 180);
  const centre = state.pieces.reduce((n, p) => n + p.y, 0) / state.pieces.length;
  for (const p of state.pieces) {
    p.y += FRONT + 9 - centre;
    p.vy = 65;
  }
  const { awarded } = simulate(state, 140);
  assert.ok(awarded.length > 0);
  assert.ok(awarded.every((p) => p.stack === 1 && p.y > FRONT));
  assert.equal(
    [...state.pieces, ...awarded].reduce((n, p) => n + p.stack, 0),
    physics.RING_SIZE * physics.TOWER_LAYERS,
  );
});

test("an intact tower holds on the lowered lip and tips when pushed from just behind the crest", () => {
  const state = table();
  physics.raiseTower(state);
  simulate(state, 180);
  state.gateBlend = 1;
  state.gateRemaining = 30;
  const centre = state.pieces.reduce((n, p) => n + p.y, 0) / state.pieces.length;
  for (const sector of state.pieces) {
    sector.y += FRONT - 2 - centre;
    sector.quiet = 0;
  }
  const positions = state.pieces.map((p) => p.y);
  assert.equal(simulate(state, 60).awarded.length, 0);
  assert.ok(state.pieces.every((p, i) => Math.abs(p.y - positions[i]) < 1e-6));
  for (const sector of state.pieces) {
    sector.quiet = 0;
    sector.vy = 55;
  }
  const { awarded } = simulate(state, 360);
  assert.ok(awarded.length > 0 && awarded.length < physics.RING_SIZE * physics.TOWER_LAYERS);
  assert.ok(awarded.every((p) => p.stack === 1));
});

test("an overhanging ring leans before releasing batches and resumes midway without a second payout", () => {
  const state = table();
  physics.raiseTower(state);
  simulate(state, 182);
  const centre = state.pieces.reduce((n, p) => n + p.y, 0) / state.pieces.length;
  for (const p of state.pieces) {
    p.y += FRONT + 9 - centre;
    p.vy = 55;
    p.quiet = 0;
  }
  simulate(state, 12);
  assert.ok(state.pieces.every((p) => p.tower && p.tipTime > 0 && p.stack === 16));
  assert.ok(state.pieces.reduce((n, p) => n + physics.layerHeight(p, 15), 0) < 6 * 15 * physics.THICKNESS);
  simulate(state, 24);
  assert.ok(state.pieces.some((p) => p.tower && p.stack < 16));
  const resume = JSON.parse(JSON.stringify(state));
  const events = (table: Team) => {
    const ticks: number[] = [];
    for (let i = 0; i < 180; i++)
      physics.step(
        table,
        1 / 60,
        () => {},
        (p) => {
          assert.equal(p.stack, 1);
          ticks.push(i);
        },
      );
    return ticks;
  };
  const paid = events(state);
  assert.ok(paid.length >= 20 && paid.at(-1) - paid[0] > 30);
  assert.deepEqual(events(resume), paid);
  assert.deepEqual(resume, state);
});

test("the opening tower stands fully supported, leaves the lift free and sheds no coins on an empty table", () => {
  const state = table(...physics.openingBoard([]));
  const lead = Math.max(...state.pieces.map((p) => p.y));
  const footprint = state.pieces[0];
  const underneath = piece(footprint.x, footprint.y, false);
  const upper = piece(footprint.x, 18, true);
  const bed = physics.openingBoard([underneath, upper]);
  assert.equal(bed.length, 7);
  assert.ok(bed.includes(upper) && !bed.includes(underneath));
  assert.ok(lead < FRONT && state.pieces.every((p) => p.tower && !p.buried));
  assert.equal(simulate(state, 180).awarded.length, 0);
  assert.ok(physics.raiseTower(state));
  assert.equal(new Set(state.pieces.map((p) => p.ringId)).size, 2);
});

test("a struck coin keeps its rim impulse long enough to cross a gap and hit the next coin", () => {
  const striker = piece(130, 185, false),
    middle = piece(154.7, 185, false),
    last = piece(184, 185, false);
  striker.vx = 90;
  const state = table(striker, middle, last);
  simulate(state, 1);
  assert.ok(middle.vx > striker.vx);
  assert.equal(last.vx, 0);
  simulate(state, 14);
  assert.ok(last.x > 185 && last.vx > 0);
});

test("a chute coin can settle on another coin and ride the shelf for several full strokes", () => {
  const base = piece(240, 12, true);
  const state = table(base, physics.launchCoin(50, 0, 0.5));
  const result = simulate(state, 5 * 228);
  assert.deepEqual(result.stacked, [base]);
  assert.deepEqual(state.pieces, [base]);
  assert.equal(base.stack, 2);
  assert.equal(base.upper, true);
  assert.deepEqual(result.awarded, []);
});

test("a drop leaves an isolated lower coin in the same lane untouched", () => {
  const lower = piece(240, 205, false);
  const state = table(lower, physics.launchCoin(50, 0, 0.5));
  simulate(state, 2 * 228);
  assert.equal(lower.y, 205);
  assert.equal(lower.vy, 0);
});

test("a glancing impact can dislodge the top coin from a pile", () => {
  const base = piece(200, 190, false, "coin", 3);
  const incoming = piece(185, 187, false);
  incoming.air = 22;
  incoming.vz = -70;
  const state = table(base, incoming);
  simulate(state, 70);
  assert.equal(base.stack, 2);
  assert.equal(state.pieces.length, 3);
  assert.equal(
    state.pieces.reduce((sum, p) => sum + p.stack, 0),
    4,
  );
});

test("a full stack receives another drop without losing or duplicating a coin", () => {
  const base = piece(210, 200, false, "coin", MAX_STACK);
  const incoming = piece(210, 200, false);
  incoming.air = 40;
  const state = table(base, incoming);
  simulate(state, 120);
  assert.equal(base.stack, MAX_STACK);
  assert.equal(state.pieces.length, 2);
  assert.ok(state.pieces.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.ok(Math.hypot(incoming.x - base.x, incoming.y - base.y) > 23);
});

test("on the same ramp a weak push stalls, a coin high on the slope slides back, and a strong push clears it", () => {
  const weak = piece(100, RAMP_START + 1, false);
  const high = piece(220, FRONT - 3, false);
  const strong = piece(350, RAMP_START + 1, false);
  weak.vy = 17;
  strong.vy = 145;
  const state = table(weak, high, strong);
  const result = simulate(state, 400);
  assert.deepEqual(result.awarded, [strong]);
  assert.ok(weak.y < FRONT);
  assert.ok(high.y < FRONT - 10);
  assert.ok(Math.abs(weak.vy) < 0.01);
});

test("a pile braced on the lip cannot be paid out whole under repeated pusher strokes", () => {
  const stack = piece(220, FRONT - 6, false, "coin", 3);
  const state = table(stack);
  for (let y = 118; y < stack.y - 10; y += 22) state.pieces.push(piece(220, y, false));
  const result = simulate(state, 228 * 5);
  assert.equal(stack.stack, 3);
  assert.ok(state.pieces.includes(stack));
  assert.ok(stack.y < FRONT);
  assert.ok(result.awarded.every((p) => p.stack === 1));
});

test("saving and resuming during a fall gives the same contacts and payout", () => {
  const state = table(piece(240, 12, true), physics.launchCoin(50, 0, 0.5));
  simulate(state, 13);
  const restored = JSON.parse(JSON.stringify(state));
  const originalResult = simulate(state, 400);
  const resumedResult = simulate(restored, 400);
  assert.deepEqual(restored, state);
  assert.deepEqual(resumedResult, originalResult);
});

test("a coin flying beyond the shelf keeps its world height and lands only on the lower bed", () => {
  const coin = piece(224, 78, true);
  Object.assign(coin, { air: 9, vy: 85, vz: -23 });
  const state = table(coin),
    landings: boolean[][] = [];
  let crossed = false;
  for (let frame = 0; frame < 60 && !landings.length; frame++) {
    const height = physics.deckHeight(coin, physics.gateRise(state)) + coin.air;
    const nextVz = coin.vz - physics.GRAVITY / 60;
    physics.step(
      state,
      1 / 60,
      (p, merged) => landings.push([p.upper, merged]),
      () => assert.fail("unexpected payout"),
    );
    if (!landings.length) {
      const newHeight = physics.deckHeight(coin, physics.gateRise(state)) + coin.air;
      assert.ok(Math.abs(newHeight - height - nextVz / 60) < 1e-8);
      assert.equal(coin.vz, nextVz);
      if (!coin.upper && newHeight > physics.SHELF_HEIGHT) crossed = true;
    }
  }
  assert.ok(crossed);
  assert.deepEqual(landings, [[false, false]]);
});

test("the shelf only catches a descending coin if its top covers the release lane at impact", () => {
  for (const [time, covered] of [
    [0, false],
    [1.9, true],
  ] as const) {
    const coin = piece(220, 104, false);
    Object.assign(coin, { air: physics.SHELF_HEIGHT + 1, vz: -85 });
    const state = table(coin),
      landings: boolean[] = [];
    state.time = time;
    physics.step(
      state,
      1 / 60,
      (p) => landings.push(p.upper),
      () => assert.fail("unexpected payout"),
    );
    assert.equal(coin.upper, covered);
    assert.deepEqual(landings, covered ? [true] : []);
    assert.equal(coin.air === 0, covered);
  }
});

test("an upper coin can land directly on a lower stack, including after restoring mid-flight", () => {
  const pile = piece(200, 90, false, "coin", 2),
    coin = piece(200, 80, true);
  Object.assign(coin, { air: 2, vy: 32, vz: -7 });
  const state = table(pile, coin);
  simulate(state, 6);
  assert.equal(coin.upper, false);
  assert.ok(coin.air > pile.stack * physics.THICKNESS);
  const restored = JSON.parse(JSON.stringify(state));
  assert.deepEqual(simulate(state, 100).stacked, [pile]);
  simulate(restored, 100);
  assert.deepEqual(restored, state);
  assert.equal(pile.stack, 3);
  assert.equal(state.pieces.length, 1);
});

test("a full pile supports a centred impact before the extra coin slips down onto the deck", () => {
  const pile = piece(210, 200, false, "coin", MAX_STACK),
    coin = piece(210, 200, false);
  const top = MAX_STACK * physics.THICKNESS;
  Object.assign(coin, { air: top + 0.3, vz: -66 });
  const state = table(pile, coin);
  simulate(state, 1);
  assert.equal(coin.air, top);
  assert.equal(coin.y, pile.y);
  let fellClear = false;
  for (let i = 0; i < 100; i++) {
    simulate(state, 1);
    const separation = Math.hypot(coin.x - pile.x, (coin.y - pile.y) / physics.DEPTH_SCALE);
    if (coin.air < top) {
      assert.ok(separation >= physics.DIAMETER - 0.2);
      fellClear = true;
      break;
    }
    assert.equal(coin.air, top);
  }
  assert.ok(fellClear);
  simulate(state, 100);
  assert.equal(coin.air, 0);
  assert.equal(pile.stack, MAX_STACK);
});

test("a coin rolling off a full pile against a side rail escapes along the rail", () => {
  const pile = piece(15, 200, false, "coin", MAX_STACK),
    coin = piece(12, 200, false);
  coin.air = 20;
  const state = table(pile, coin);
  simulate(state, 140);
  assert.equal(coin.air, 0);
  assert.equal(pile.stack, MAX_STACK);
  assert.ok(coin.y > pile.y + 20);
});

test("falling rims collide before two discs pass through each other, but clear a lower trajectory", () => {
  for (const [lift, shouldHit] of [
    [0, true],
    [14, false],
  ] as const) {
    const left = piece(200, 190, false),
      right = piece(230, 190, false);
    Object.assign(left, { air: 40 + lift, vx: 92 });
    Object.assign(right, { air: 40, vx: -92 });
    const state = table(left, right);
    simulate(state, 14);
    if (shouldHit) {
      assert.ok(right.x - left.x >= physics.DIAMETER - 0.13);
      assert.ok(Math.abs(left.vx - right.vx) < 0.01);
    } else {
      assert.ok(left.x > right.x);
      assert.equal(left.vx, 92);
    }
  }
});

test("a low side impact transfers horizontal momentum to a stack without climbing through its wall", () => {
  const stack = piece(210, 190, false, "coin", 3),
    incoming = piece(184, 190, false);
  Object.assign(incoming, { air: 5, vx: 110, vz: -2 });
  const state = table(stack, incoming);
  simulate(state, 3);
  assert.ok(stack.x > 210 && stack.vx > 0);
  assert.ok(incoming.vx >= 0 && incoming.vx < 110);
  assert.ok(stack.x - incoming.x >= physics.DIAMETER - 0.13);
  assert.ok(incoming.air < 5);
  assert.equal(stack.stack, 3);
});

test("one fast step cannot tunnel through a rim even when the two end footprints do not overlap", () => {
  const slow = piece(210, 190, false),
    fast = piece(166, 190, false);
  Object.assign(fast, { air: 2, vx: 5000 });
  const state = table(slow, fast);
  simulate(state, 1);
  assert.ok(fast.x < slow.x);
  assert.ok(slow.x - fast.x >= physics.DIAMETER - 0.13);
  assert.ok(slow.vx > 0);
});

test("a disc catching another in mid-air remains above its top face", () => {
  const lower = piece(200, 190, false),
    upper = piece(204, 190, false);
  Object.assign(lower, { air: 31, vz: -5 });
  Object.assign(upper, { air: 37, vz: -96 });
  const state = table(lower, upper);
  for (let i = 0; i < 7; i++) {
    simulate(state, 1);
    assert.ok(upper.air - lower.air >= physics.THICKNESS - 1e-7);
  }
});

test("an off-centre landing keeps the position and tone of each layer across save and restore", () => {
  const base = piece(200, 190, false, "coin", 2),
    incoming = piece(209, 190, false, "coin", 1, 1);
  Object.assign(incoming, { air: 8, vz: -48 });
  const state = table(base, incoming);
  simulate(state, 1);
  assert.equal(base.stack, 3);
  assert.deepEqual(physics.layerOffset(base, 2), { x: 9, y: 0, tone: 1 });
  const restored = JSON.parse(JSON.stringify(state));
  assert.deepEqual(physics.layerOffset(restored.pieces[0], 2), base.layers[1]);
  simulate(state, 120);
  simulate(restored, 120);
  assert.deepEqual(state, restored);
});

test("a pile pushed past the upper edge releases its layers at their existing heights and offsets", () => {
  const pile = piece(210, physics.shelfEdge(0) - 0.05, true, "coin", 3);
  pile.layers = [
    { x: 3, y: 0, tone: 1 },
    { x: -2, y: 1, tone: 0 },
  ];
  pile.vy = 40;
  const state = table(pile);
  simulate(state, 1);
  assert.deepEqual(
    state.pieces.map((p) => p.stack),
    [1, 1, 1],
  );
  for (const [i, disc] of state.pieces.entries()) {
    assert.equal(
      disc.air + physics.deckHeight(disc, physics.gateRise(state)),
      physics.SHELF_HEIGHT + i * physics.THICKNESS,
    );
    assert.equal(disc.vy, pile.vy);
  }
  assert.equal(state.pieces[1].x, pile.x + 3);
  assert.equal(state.pieces[2].x, pile.x - 2);
  simulate(state, 120);
  assert.equal(
    state.pieces.reduce((sum, p) => sum + p.stack, 0),
    3,
  );
});

test("a packed bed against a rail and the ramp stays still through further empty strokes", () => {
  const state = table();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 6; col++) {
      state.pieces.push(
        piece(
          12 + col * 23.4 + (row % 2) * 5,
          133 + row * 21.2 + ((col * 11 + row * 3) % 5),
          false,
          "coin",
          (col + 2 * row) % 13 === 0 ? 2 : 1,
        ),
      );
    }
  }
  simulate(state, 4 * 228);
  const settled = new Map(state.pieces.map((p) => [p, { x: p.x, y: p.y }]));
  for (let n = 0; n < 2 * 228; n++) {
    const { awarded } = simulate(state, 1);
    assert.equal(awarded.length, 0);
    for (const [p, start] of settled) assert.ok(Math.hypot(p.x - start.x, p.y - start.y) < 0.05);
  }
});

test("a resting coin wakes on impact and a sleeping coin on the steep lip wakes without support", () => {
  const resting = piece(200, 210, false);
  const state = table(resting);
  simulate(state, 80);
  const rolling = piece(200, 174, false);
  rolling.vy = 95;
  state.pieces.push(rolling);
  simulate(state, 90);
  assert.ok(resting.y > 211);
  const unsupported = piece(320, FRONT - 3, false);
  unsupported.quiet = 16;
  state.pieces.push(unsupported);
  simulate(state, 140);
  assert.ok(unsupported.y < FRONT - 8);
});

test("the gate cycles smoothly while its hinge and the flat bed stay fixed", () => {
  const crest = (time: number) => physics.rampHeight(FRONT, physics.lipRise(time));
  assert.ok(crest(0) - crest(1.9) >= 22);
  assert.equal(crest(0), crest(3.8));
  let prior = crest(0);
  for (let frame = 1; frame <= 228; frame++) {
    const time = frame / 60,
      rise = physics.lipRise(time);
    assert.equal(physics.rampHeight(RAMP_START, rise), 0);
    assert.equal(physics.rampSlope(RAMP_START - 1, rise), 0);
    assert.ok(Math.abs(crest(time) - prior) < 0.4);
    prior = crest(time);
  }
});

test("coins and upright gems clear the entire moving ramp between physics ticks", () => {
  const arenaBed = bed.engine;
  for (const engine of [physics, arenaBed]) {
    const radius = (engine.DIAMETER * engine.DEPTH_SCALE) / 2;
    for (const y of [engine.RAMP_START - 2, engine.RAMP_START + 8, engine.FRONT - 2]) {
      for (const kind of ["coin", "jade", "ruby", "crystal"] as const) {
        const p = engine.piece(250, y, false, kind);
        const state = table(p);
        for (let frame = 0; frame < 240; frame++) {
          if (frame === 36) state.gateRemaining = 0.5;
          engine.step(
            state,
            1 / 60,
            () => {},
            () => assert.fail("unexpected payout"),
          );
          const old = engine.previousPose(p);
          for (const alpha of [0, 0.5, 1]) {
            const at = old.y + (p.y - old.y) * alpha,
              rise = engine.renderRise(state, alpha);
            const bottom = engine.renderBottom(p, at, rise, alpha);
            const grade = kind === "coin" ? engine.coinSlope(at, rise, bottom) : 0;
            for (const offset of [-radius, 0, Math.min(radius, engine.FRONT - at)]) {
              assert.ok(bottom + grade * offset >= engine.rampHeight(at + offset, rise) - 1e-8);
            }
          }
        }
      }
    }
  }
});

test("a fast airborne coin or gem hits the rising gate before it can be credited across the crest", () => {
  for (const kind of ["coin", "ruby"] as const) {
    const p = piece(220, FRONT - 8, false, kind);
    Object.assign(p, { air: 1, vy: 850, vz: -400 });
    const state = table(p);
    state.time = 3.6;
    physics.step(
      state,
      1 / 60,
      () => {},
      () => assert.fail("unexpected payout"),
    );
    assert.ok(p.y < FRONT && p.air === 0 && p.vy < 850);
  }
});

test("a tipping coin or gem keeps its trailing edge above a moving lip until it clears", () => {
  const depth = (physics.DIAMETER * physics.DEPTH_SCALE) / 2;
  for (const kind of ["coin", "crystal"] as const) {
    const p = piece(230, FRONT + 0.1, false, kind);
    const fall = { ...physics.startDischarge(p, 8, 1 / 60), kind };
    let supported = false,
      falling = false;
    for (let i = 0; i < 50; i++) {
      const rise = 8 + 4 * Math.sin(i / 8);
      physics.advanceDischarge(fall, 1 / 60, rise);
      if (fall.y - FRONT < depth) {
        supported = true;
        assert.ok(fall.z - (fall.y - FRONT) * fall.grade >= rise - 1e-8);
      } else if (fall.z < 0) falling = true;
    }
    assert.ok(supported && falling);
  }
});

test("the same incoming coin clears a lowered gate and stays on the table at a raised gate", () => {
  for (const [time, expectedPayout] of [
    [0, 0],
    [1.9, 1],
  ]) {
    const coin = piece(230, FRONT - 12, false);
    coin.vy = 65;
    const state = table(coin);
    state.time = time;
    assert.equal(simulate(state, 150).awarded.length, expectedPayout);
  }
});
