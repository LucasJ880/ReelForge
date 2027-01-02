import assert from "node:assert/strict";
import test from "node:test";
import {
  SUNNYSHUTTER_CLIENT_LOCK_ID,
  resolveClientLockProfile,
  usesSunnyShutterLocks,
} from "../src/lib/video-generation/client-lock-profiles";

test("explicit sunnyshutter ids resolve", () => {
  assert.equal(
    resolveClientLockProfile({ clientLockProfileId: "sunnyshutter" }),
    SUNNYSHUTTER_CLIENT_LOCK_ID,
  );
  assert.equal(
    resolveClientLockProfile({ clientLockProfileId: "sunny-shutter" }),
    SUNNYSHUTTER_CLIENT_LOCK_ID,
  );
});

test("another client's explicit id does not get the SunnyShutter locks", () => {
  assert.equal(resolveClientLockProfile({ clientLockProfileId: "acme-blinds" }), null);
});

test("brand name heuristics match SunnyShutter only", () => {
  assert.equal(
    resolveClientLockProfile({ brandName: "SUNNY Shutters" }),
    SUNNYSHUTTER_CLIENT_LOCK_ID,
  );
  assert.equal(
    resolveClientLockProfile({ brandName: "sunnyshutter.ca" }),
    SUNNYSHUTTER_CLIENT_LOCK_ID,
  );
  assert.equal(
    resolveClientLockProfile({ brandName: "Acme plantation shutters" }),
    null,
  );
  assert.equal(resolveClientLockProfile({}), null);
});

test("usesSunnyShutterLocks is true only for that profile", () => {
  assert.equal(usesSunnyShutterLocks("sunnyshutter"), true);
  assert.equal(usesSunnyShutterLocks(null), false);
});
