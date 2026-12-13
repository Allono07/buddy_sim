import { test } from "node:test";
import assert from "node:assert/strict";
import {
  initialState,
  reducer,
  metrics,
  routeTo,
  HOME,
  START,
  delay,
  distance,
  formatSpokenAlert,
} from "./engine.js";
import { executeSimLiveToolCall } from "./geminiClient.js";
test("route preserves eleven points, endpoints, timing and distance", () => {
  const route = routeTo(START, HOME);
  assert.equal(route.length, 11);
  assert.deepEqual(route[0], START);
  assert.deepEqual(route[10], HOME);
  assert.equal(delay(3), 400);
  assert.equal(delay(0.5), 2400);
  assert.ok(distance(START, HOME) > 500);
});
test("offline start is blocked; pause resumes without restarting progress", () => {
  let s = reducer(initialState, { type: "start" });
  assert.equal(s.moving, false);
  s = reducer(s, { type: "online" });
  s = reducer(s, { type: "start" });
  s = reducer(s, { type: "tick" });
  s = reducer(s, { type: "pause" });
  assert.equal(s.paused, true);
  assert.equal(reducer(s, { type: "tick" }).step, 1);
  s = reducer(s, { type: "pause" });
  assert.equal(s.moving, true);
  s = reducer(s, { type: "tick" });
  assert.equal(s.step, 2);
});
test("full route triggers one nearby notification, optional voice, then arrives", () => {
  let s = reducer({ ...initialState, autoVoice: true }, { type: "demo" });
  for (let i = 0; i < 12; i++) s = reducer(s, { type: "tick" });
  assert.equal(s.notifications, 1);
  assert.equal(s.calls, 1);
  assert.equal(s.arrived, true);
  assert.deepEqual(s.truck, HOME);
  assert.equal(metrics(s).progress, 100);
  assert.equal(metrics(s).eta, "0:00");
  assert.equal(s.moving, false);
});
test("reset and offline stop movement, clear resets counters and events", () => {
  let s = reducer(initialState, { type: "demo" });
  s = reducer(s, { type: "tick" });
  s = reducer(s, { type: "notify" });
  s = reducer(s, { type: "reset" });
  assert.deepEqual(s.truck, START);
  assert.equal(s.step, 0);
  assert.equal(s.notice, false);
  s = reducer(s, { type: "online" });
  assert.equal(s.online, false);
  s = reducer(s, { type: "clear" });
  assert.deepEqual(s.events, []);
  assert.equal(s.notifications, 0);
});
test("disabled push suppresses automatic notifications and location reroutes", () => {
  let s = reducer({ ...initialState, push: false }, { type: "demo" });
  for (let i = 0; i < 12; i++) s = reducer(s, { type: "tick" });
  assert.equal(s.notifications, 0);
  const home = [13, 78];
  s = reducer(s, { type: "location", value: home });
  assert.deepEqual(s.route.at(-1), home);
  assert.equal(s.step, 0);
});

test("geo auto-assignment matches SG Palya, clears outside zones, and preserves manual override", () => {
  let s = reducer(initialState, {
    type: "location",
    value: [12.9335, 77.6055],
    address: "4th Cross, SG Palya",
  });
  assert.equal(s.assignmentMode, "auto_geo");
  assert.equal(s.assignedRiderId, "rider-sg-palya");

  s = reducer(s, {
    type: "location",
    value: [13.05, 77.5],
    address: "Far North",
  });
  assert.equal(s.assignmentMode, "unassigned");
  assert.equal(s.assignedRiderId, null);

  s = reducer(s, {
    type: "set_manual_override",
    enabled: true,
    riderId: "rider-sg-palya",
  });
  assert.equal(s.assignmentMode, "admin");
  assert.equal(s.assignedRiderId, "rider-sg-palya");

  s = reducer(s, { type: "location", value: HOME, address: "Central" });
  assert.equal(s.assignmentMode, "admin");
  assert.equal(s.assignedRiderId, "rider-sg-palya");
});

test("AI assistant flows support map query, report confirmation, rider resolution, admin analytics, and spoken TTS", () => {
  const spoken = formatSpokenAlert(30, "KA-01-AB-1234", "SG Palya Zone");
  assert.equal(
    spoken,
    "TrashBuddy is 30 meters away, vehicle number K A 01 A B 1234, near SG Palya Zone.",
  );

  // Resident asks where rider is -> executes getVehicleStatus tool
  let s = reducer(initialState, { type: "online" });
  const dispatch = (a) => {
    s = reducer(s, a);
  };
  const locRes = executeSimLiveToolCall(
    "resident",
    "getVehicleStatus",
    {},
    () => s,
    dispatch,
  );
  assert.equal(locRes.assigned, true);
  assert.equal(locRes.vehicle.vehicleNumber, "KA-01-1234");

  // Resident prepares + confirms missed pickup report
  const prepRes = executeSimLiveToolCall(
    "resident",
    "prepareMissedCollectionReport",
    { description: "Missed pickup on 4th Cross" },
    () => s,
    dispatch,
  );
  assert.equal(prepRes.requiresConfirmation, true);
  executeSimLiveToolCall(
    "resident",
    "confirmPreparedAction",
    {},
    () => s,
    dispatch,
  );
  assert.equal(s.serviceRequests[0].id, "REQ-103");
  assert.equal(s.serviceRequests[0].assignedRiderId, "rider-central-01");

  // Rider prepares + confirms marking request resolved
  const riderPrep = executeSimLiveToolCall(
    "rider",
    "prepareServiceRequestStatusUpdate",
    { requestId: "REQ-103", status: "resolved" },
    () => s,
    dispatch,
  );
  assert.equal(riderPrep.requiresConfirmation, true);
  executeSimLiveToolCall("rider", "confirmPreparedAction", {}, () => s, dispatch);
  assert.equal(s.serviceRequests[0].status, "resolved");

  // Admin analytics reflects live totals
  const adminRes = executeSimLiveToolCall(
    "admin",
    "getAdminAnalytics",
    {},
    () => s,
    dispatch,
  );
  assert.equal(adminRes.totalUsers, 48);
  assert.equal(adminRes.serviceRequests.byStatus.resolved, 1);

  // Predicted arrival ETA + distance-sorted rider pending requests + route issue skip
  const etaRes = executeSimLiveToolCall("resident", "getPredictedArrival", {}, () => s, dispatch);
  assert.equal(etaRes.assigned, true);
  assert.ok(etaRes.estimatedMinutes >= 1);
  assert.equal(etaRes.historicalWindow.label, "8:15 AM – 8:35 AM");

  const reqWithDup = {
    ...s,
    serviceRequests: [
      { id: "REQ-FAR", assignedRiderId: "rider-central-01", status: "open", latitude: 12.99, longitude: 77.62 },
      { id: "REQ-NEAR", assignedRiderId: "rider-central-01", status: "open", latitude: s.truck[0] + 0.0001, longitude: s.truck[1] },
    ],
  };
  const pendingSorted = executeSimLiveToolCall("rider", "getPendingRequests", {}, () => reqWithDup, dispatch);
  assert.equal(pendingSorted.requests[0].id, "REQ-NEAR");

  const skipPrep = executeSimLiveToolCall(
    "rider",
    "prepareRouteIssue",
    { streetId: "st-2", reason: "Road blocked for metro work" },
    () => s,
    dispatch,
  );
  assert.equal(skipPrep.requiresConfirmation, true);
  executeSimLiveToolCall("rider", "confirmPreparedAction", {}, () => s, dispatch);
  const skippedStreet = s.riderStreets.find((st) => st.id === "st-2");
  assert.equal(skippedStreet.issue, true);
  assert.equal(skippedStreet.issueReason, "Road blocked for metro work");
  assert.match(s.routeIssueNotice, /Church Street/);
});

test("dummy notification center records seeded items, broadcasts, voice/proximity alerts, removals, and clear all", () => {
  assert.ok(initialState.notificationHistory.length >= 3);
  assert.ok(initialState.notificationHistory.some((n) => n.type === "waste_admin_broadcast"));

  let s = reducer(initialState, {
    type: "send_dummy_broadcast",
    title: "Public Holiday Collection Delay",
    body: "No collection today",
  });
  assert.equal(s.notifications, 1);
  assert.equal(s.notice, true);
  assert.equal(s.broadcastNotice.title, "Public Holiday Collection Delay");
  assert.equal(s.notificationHistory[0].type, "waste_admin_broadcast");
  assert.equal(s.notificationHistory[0].read, false);

  s = reducer(s, { type: "mark_notifications_read" });
  assert.ok(s.notificationHistory.every((n) => n.read === true));

  const firstId = s.notificationHistory[0].id;
  const prevLen = s.notificationHistory.length;
  s = reducer(s, { type: "remove_notification", id: firstId });
  assert.equal(s.notificationHistory.length, prevLen - 1);

  s = reducer(s, { type: "clear_notifications" });
  assert.deepEqual(s.notificationHistory, []);
});
