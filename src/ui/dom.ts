import type { AbilityDef, PowerKind } from '../game';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

const PIPS: Record<number, [number, number][]> = {
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [3, 1], [1, 3], [3, 3]],
  5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
  6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]],
};

/** A small die face drawn in SVG, for the faces that trigger a power. */
export function dieFace(value: number): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 4 4');
  svg.setAttribute('class', 'die-face');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `die showing ${value}`);
  const rect = document.createElementNS(ns, 'rect');
  rect.setAttribute('x', '0.15');
  rect.setAttribute('y', '0.15');
  rect.setAttribute('width', '3.7');
  rect.setAttribute('height', '3.7');
  rect.setAttribute('rx', '0.8');
  svg.append(rect);
  for (const [x, y] of PIPS[value] ?? []) {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', String(x));
    c.setAttribute('cy', String(y));
    c.setAttribute('r', '0.42');
    svg.append(c);
  }
  return svg;
}

export const KIND_LABEL: Record<PowerKind, string> = {
  automatic: 'Automatic',
  optional: 'Optional',
  passive: 'Passive',
};

export const MOVE_LABEL: Record<string, string> = {
  roll: 'Rolls along',
  fly: 'Flies',
  slide: 'Slides',
  hop: 'Hops',
  waddle: 'Waddles',
  zap: 'Teleports between channels',
};

/** The tag row of a power: its kind and the die faces that set it off. */
export function powerTags(ability: AbilityDef): HTMLElement {
  const row = el('div', 'power-tags');
  row.append(el('span', `kind kind-${ability.kind}`, KIND_LABEL[ability.kind]));
  if (ability.faces?.length) {
    const faces = el('span', 'faces');
    faces.append(el('span', 'faces-label', 'On'));
    ability.faces.forEach((f) => faces.append(dieFace(f)));
    row.append(faces);
  }
  return row;
}

/** The two card lines: what the character is good at and what it pays for it. */
export function proCon(ability: AbilityDef): HTMLElement {
  const list = el('dl', 'pro-con');
  list.append(
    el('dt', 'pro', 'Strength'),
    el('dd', 'pro', ability.pro),
    el('dt', 'con', 'Weakness'),
    el('dd', 'con', ability.con),
  );
  return list;
}
