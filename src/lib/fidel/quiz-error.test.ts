import assert from "node:assert/strict";
import { test } from "node:test";
import { describeQuizError, LearnerError } from "./quiz-error.ts";

test("describeQuizError: a message written for the learner is shown as it is", () => {
  assert.deepEqual(describeQuizError(new LearnerError("That answer was already recorded.")), {
    message: "That answer was already recorded.",
    signedOut: false,
  });
  assert.deepEqual(describeQuizError(new LearnerError("You're logged out.", true)), {
    message: "You're logged out.",
    signedOut: true,
  });
});

test("describeQuizError: a lost connection never shows the browser's own wording", () => {
  // Chrome, Safari and Firefox.
  for (const wording of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) {
    const { message, signedOut } = describeQuizError(new TypeError(wording));
    assert.match(message, /check your connection/i);
    assert.match(message, /saved/);
    assert.ok(!message.includes(wording));
    assert.equal(signedOut, false);
  }
});

test("describeQuizError: any other failure stays generic and suggests a reload", () => {
  for (const error of [new Error("An unexpected response was received from the server."), "boom", undefined]) {
    const { message, signedOut } = describeQuizError(error);
    assert.match(message, /reload the page/);
    assert.doesNotMatch(message, /unexpected response|boom|connection/);
    assert.equal(signedOut, false);
  }
});
