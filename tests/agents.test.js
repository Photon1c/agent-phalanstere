import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers.js';

// Minimal canvas stub for building.js's module-level texture (no DOM in Node).
globalThis.document = {
  createElement() {
    return {
      width: 0, height: 0,
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {}, set fillStyle(_) {},
      }),
    };
  },
};
const THREE = await import('three');
const { Agent } = await import('../public/js/agents.js');

test('Zordon uses the energy-tube hover/glide variant', () => {
  const spot = { x: 0, y: 0, z: 0, face: 0, kind: 'desk', sit: 0, busy: null };
  const home = { spots: [spot], ry: 0, matrix: new THREE.Matrix4(), slot: { floor: 0, block: 'C', bay: 0 } };
  const world = { seed: '1808', social: [], dims: { centralBays: 5 } };
  const z = new Agent({ id: '9.0', name: 'Zordon', provider: 'openai', model: 'gpt-6.2-sol', role: 'You are Zordon, a floating head in an energy tube.' }, 0xffffff, home, world);
  assert.equal(z.variant, 'zordon');
  assert.ok(z.zordonFx);
  assert.equal(z.legs[0].visible, false);
  z.update(0.016, 1);
  assert.ok(z.body.position.y > 0.5, 'body hovers above the floor');
  assert.equal(Math.abs(z.legs[0].rotation.x), 0, 'no walking leg swing');
  const other = new Agent({ id: '0.0', name: 'Muse', provider: 'openai', model: 'gpt-6.2-sol', role: 'Writes drafts.' }, 0xffffff, { spots: [{ ...spot, busy: null }], ry: 0, matrix: new THREE.Matrix4(), slot: { floor: 0, block: 'C', bay: 0 } }, world);
  assert.equal(other.variant, 'default');
  assert.equal(other.zordonFx, undefined);
});
