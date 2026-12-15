import type { TrackDef, TrackNode } from './types';

export function getNode(track: TrackDef, id: string): TrackNode {
  const node = track.nodes.find((n) => n.id === id);
  if (!node) throw new Error(`Unknown space "${id}" on track "${track.id}"`);
  return node;
}

export function startNode(track: TrackDef): TrackNode {
  const node = track.nodes.find((n) => n.kind === 'start');
  if (!node) throw new Error(`Track "${track.id}" has no start space`);
  return node;
}

/** Spaces reachable in one step from `nodeId`. */
export function availableExits(track: TrackDef, nodeId: string): string[] {
  return getNode(track, nodeId).next.map((link) => link.to);
}

/** Fewest steps from `nodeId` to the finish, or Infinity if it is unreachable. */
export function distanceToFinish(track: TrackDef, nodeId: string): number {
  const dist = new Map<string, number>([[nodeId, 0]]);
  const queue = [nodeId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = getNode(track, id);
    const d = dist.get(id)!;
    if (node.kind === 'finish') return d;
    for (const to of availableExits(track, id)) {
      if (!dist.has(to)) {
        dist.set(to, d + 1);
        queue.push(to);
      }
    }
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * Spaces between `a` and `b` walking links in either direction, or Infinity
 * if farther than `max`.
 */
export function trackDistance(track: TrackDef, a: string, b: string, max: number): number {
  return bfs(track, a, b, max, true);
}

/** Spaces from `from` forward to `to`, or Infinity if farther than `max`. */
export function forwardDistance(track: TrackDef, from: string, to: string, max: number): number {
  return bfs(track, from, to, max, false);
}

/**
 * Spaces walked going forward from `from` to `to` (both included), by the fewest steps, or null if
 * `to` is not reachable within `max` steps.
 */
export function forwardPath(track: TrackDef, from: string, to: string, max: number): string[] | null {
  if (from === to) return [from];
  const parent = new Map<string, string>();
  let frontier = [from];
  for (let d = 1; d <= max && frontier.length > 0; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const l of getNode(track, id).next) {
        if (l.to === from || parent.has(l.to)) continue;
        parent.set(l.to, id);
        if (l.to === to) {
          const path = [to];
          while (path[0] !== from) path.unshift(parent.get(path[0])!);
          return path;
        }
        next.push(l.to);
      }
    }
    frontier = next;
  }
  return null;
}

const reverseLinks = new WeakMap<TrackDef, Map<string, string[]>>();

function predecessors(track: TrackDef): Map<string, string[]> {
  let map = reverseLinks.get(track);
  if (!map) {
    map = new Map(track.nodes.map((n) => [n.id, [] as string[]]));
    for (const n of track.nodes) for (const l of n.next) map.get(l.to)!.push(n.id);
    reverseLinks.set(track, map);
  }
  return map;
}

function bfs(track: TrackDef, from: string, to: string, max: number, undirected: boolean): number {
  if (from === to) return 0;
  const preds = predecessors(track);
  const seen = new Set([from]);
  let frontier = [from];
  for (let d = 1; d <= max && frontier.length > 0; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      const around = getNode(track, id).next.map((l) => l.to);
      if (undirected) around.push(...preds.get(id)!);
      for (const n of around) {
        if (n === to) return d;
        if (!seen.has(n)) {
          seen.add(n);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return Number.POSITIVE_INFINITY;
}

/** Throws with a readable message if the track data is inconsistent. */
export function validateTrack(track: TrackDef): void {
  const ids = new Set<string>();
  for (const node of track.nodes) {
    if (ids.has(node.id)) throw new Error(`Duplicate space id "${node.id}"`);
    ids.add(node.id);
  }
  const starts = track.nodes.filter((n) => n.kind === 'start');
  const finishes = track.nodes.filter((n) => n.kind === 'finish');
  if (starts.length !== 1) throw new Error('Track needs exactly one start space');
  if (finishes.length !== 1) throw new Error('Track needs exactly one finish space');
  for (const node of track.nodes) {
    if (node.kind !== 'finish' && node.next.length === 0) throw new Error(`Space "${node.id}" is a dead end`);
    for (const link of node.next) {
      if (!ids.has(link.to)) throw new Error(`Space "${node.id}" links to unknown space "${link.to}"`);
    }
  }
  for (const node of track.nodes) {
    if (distanceToFinish(track, node.id) === Number.POSITIVE_INFINITY) {
      throw new Error(`Finish is unreachable from space "${node.id}"`);
    }
  }
}
