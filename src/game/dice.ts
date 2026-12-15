/** A die is just a function returning the next face. Inject a scripted one in tests. */
export type Dice = () => number;

export function randomDice(faces: number, random: () => number = Math.random): Dice {
  return () => 1 + Math.floor(random() * faces);
}

/** Returns the given values in order, then throws: tests should script every roll they make. */
export function scriptedDice(values: number[]): Dice {
  const queue = [...values];
  return () => {
    const next = queue.shift();
    if (next === undefined) throw new Error('scriptedDice ran out of values');
    return next;
  };
}
