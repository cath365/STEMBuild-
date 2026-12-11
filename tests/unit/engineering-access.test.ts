import test from "node:test";
import assert from "node:assert/strict";
import { reviewableByTeacher } from "../../src/lib/engineering-access";

test("a teacher may view only projects of active students in their own classes, never their own through this rule", () => {
  assert.deepEqual(reviewableByTeacher("t1"), {
    ownerId: { not: "t1" },
    owner: { role: "STUDENT", enrollments: { some: { status: "ACTIVE", classroom: { teacherId: "t1" } } } },
  });
  // The rule is built from the viewer alone: another teacher gets their own classes, not t1's.
  assert.notDeepEqual(reviewableByTeacher("t2"), reviewableByTeacher("t1"));
});
