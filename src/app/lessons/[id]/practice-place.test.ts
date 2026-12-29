import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { loadPractice, savePractice, type PracticeState } from "./practice-place.ts";

const place = { key: "practice:learner:fidel-01", letters: "ሀhā ለle" };
const state: PracticeState = {
  queue: [
    {
      view: { instruction: "What sound does this make?", prompt: "ለ", promptIsFidel: true, options: ["le", "hā"], optionsAreFidel: false },
      answerIndex: 0,
      retry: true,
    },
  ],
  right: 3,
  firstTries: 4,
};

function setStorage(localStorage: Partial<Storage>) {
  Object.defineProperty(globalThis, "window", { value: { localStorage }, configurable: true });
}
function memory() {
  const items = new Map<string, string>();
  setStorage({
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  });
}
afterEach(() => Reflect.deleteProperty(globalThis, "window"));

test("practice place: comes back as it was left, until it's forgotten", () => {
  memory();
  assert.equal(loadPractice(place), null);
  savePractice(place, state);
  assert.deepEqual(loadPractice(place), state);
  assert.equal(loadPractice({ ...place, key: "practice:someone-else:fidel-01" }), null);
  savePractice(place, null);
  assert.equal(loadPractice(place), null);
});

test("practice place: dropped once a letter or sound it can ask about was edited", () => {
  memory();
  savePractice(place, state);
  assert.equal(loadPractice({ ...place, letters: "ሀhā ለlä" }), null);
});

test("practice place: a browser that blocks storage doesn't break Practice", () => {
  const blocked = () => {
    throw new Error("SecurityError");
  };
  setStorage({ getItem: blocked, setItem: blocked, removeItem: blocked });
  savePractice(place, state);
  savePractice(place, null);
  assert.equal(loadPractice(place), null);
});
