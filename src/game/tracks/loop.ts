import type { TrackDef } from '../types';

/**
 * "Volta Completa": one loop of 31 spaces around a printed board. The race starts at the top
 * left, runs right along the top, down the right side, back left along the bottom and ends at the
 * finish on the left side: 30 steps, roughly 8 turns each with a 1–6 die before powers
 * shake things up.
 *
 * Spaces sit on a 1.3-unit grid (rows at z = -1.95, -0.65, 0.65 and 1.95); the inner two rows are the
 * board's open middle. Plain data: edit freely, `validateTrack` and the tests check the connections.
 */
export const loopTrack: TrackDef = {
  id: 'volta-completa',
  name: 'Volta Completa',
  nodes: [
    { id: 'start', kind: 'start', pos: { x: -8.45, y: 0, z: -1.95 }, next: [{ to: 'c1' }] },
    { id: 'c1', kind: 'path', pos: { x: -7.15, y: 0, z: -1.95 }, next: [{ to: 'c2' }] },
    { id: 'c2', kind: 'path', pos: { x: -5.85, y: 0, z: -1.95 }, next: [{ to: 'c3' }] },
    { id: 'c3', kind: 'path', pos: { x: -4.55, y: 0, z: -1.95 }, next: [{ to: 'c4' }] },
    { id: 'c4', kind: 'path', pos: { x: -3.25, y: 0, z: -1.95 }, next: [{ to: 'c5' }] },
    { id: 'c5', kind: 'path', pos: { x: -1.95, y: 0, z: -1.95 }, next: [{ to: 'c6' }] },
    { id: 'c6', kind: 'path', pos: { x: -0.65, y: 0, z: -1.95 }, next: [{ to: 'c7' }] },
    { id: 'c7', kind: 'path', pos: { x: 0.65, y: 0, z: -1.95 }, next: [{ to: 'c8' }] },
    { id: 'c8', kind: 'path', pos: { x: 1.95, y: 0, z: -1.95 }, next: [{ to: 'c9' }] },
    { id: 'c9', kind: 'path', pos: { x: 3.25, y: 0, z: -1.95 }, next: [{ to: 'c10' }] },
    { id: 'c10', kind: 'path', pos: { x: 4.55, y: 0, z: -1.95 }, next: [{ to: 'c11' }] },
    { id: 'c11', kind: 'path', pos: { x: 5.85, y: 0, z: -1.95 }, next: [{ to: 'c12' }] },
    { id: 'c12', kind: 'path', pos: { x: 7.15, y: 0, z: -1.95 }, next: [{ to: 'c13' }] },
    { id: 'c13', kind: 'path', pos: { x: 8.45, y: 0, z: -1.95 }, next: [{ to: 'c14' }] },
    { id: 'c14', kind: 'path', pos: { x: 8.45, y: 0, z: -0.65 }, next: [{ to: 'c15' }] },
    { id: 'c15', kind: 'path', pos: { x: 8.45, y: 0, z: 0.65 }, next: [{ to: 'c16' }] },
    { id: 'c16', kind: 'path', pos: { x: 8.45, y: 0, z: 1.95 }, next: [{ to: 'c17' }] },
    { id: 'c17', kind: 'path', pos: { x: 7.15, y: 0, z: 1.95 }, next: [{ to: 'c18' }] },
    { id: 'c18', kind: 'path', pos: { x: 5.85, y: 0, z: 1.95 }, next: [{ to: 'c19' }] },
    { id: 'c19', kind: 'path', pos: { x: 4.55, y: 0, z: 1.95 }, next: [{ to: 'c20' }] },
    { id: 'c20', kind: 'path', pos: { x: 3.25, y: 0, z: 1.95 }, next: [{ to: 'c21' }] },
    { id: 'c21', kind: 'path', pos: { x: 1.95, y: 0, z: 1.95 }, next: [{ to: 'c22' }] },
    { id: 'c22', kind: 'path', pos: { x: 0.65, y: 0, z: 1.95 }, next: [{ to: 'c23' }] },
    { id: 'c23', kind: 'path', pos: { x: -0.65, y: 0, z: 1.95 }, next: [{ to: 'c24' }] },
    { id: 'c24', kind: 'path', pos: { x: -1.95, y: 0, z: 1.95 }, next: [{ to: 'c25' }] },
    { id: 'c25', kind: 'path', pos: { x: -3.25, y: 0, z: 1.95 }, next: [{ to: 'c26' }] },
    { id: 'c26', kind: 'path', pos: { x: -4.55, y: 0, z: 1.95 }, next: [{ to: 'c27' }] },
    { id: 'c27', kind: 'path', pos: { x: -5.85, y: 0, z: 1.95 }, next: [{ to: 'c28' }] },
    { id: 'c28', kind: 'path', pos: { x: -7.15, y: 0, z: 1.95 }, next: [{ to: 'c29' }] },
    { id: 'c29', kind: 'path', pos: { x: -8.45, y: 0, z: 1.95 }, next: [{ to: 'finish' }] },
    { id: 'finish', kind: 'finish', pos: { x: -8.45, y: 0, z: 0.65 }, next: [] },
  ],
};
