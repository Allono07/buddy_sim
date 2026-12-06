export const START = [12.975, 77.598];
export const HOME = [12.9716, 77.5946];

export const DEFAULT_ZONES = [
  {
    id: "zone-central",
    riderId: "rider-central-01",
    riderName: "Allen Thomson",
    vehicleNumber: "KA-01-1234",
    label: "MG Road / Central Zone",
    center: [12.9716, 77.5946],
    radiusMeters: 1600,
    active: true,
  },
  {
    id: "zone-sg-palya",
    riderId: "rider-sg-palya",
    riderName: "Ramesh Kumar",
    vehicleNumber: "KA-01-AB-5678",
    label: "SG Palya Zone",
    center: [12.9335, 77.6055],
    radiusMeters: 1100,
    active: true,
  },
];

export const routeTo = (start, end) =>
  Array.from({ length: 11 }, (_, i) =>
    start.map((v, j) => v + ((end[j] - v) * i) / 10),
  );

export const delay = (speed) => 1200 / Math.max(0.5, speed);

export function distance(a, b) {
  const rad = (n) => (n * Math.PI) / 180;
  const x =
    Math.sin(rad(b[0] - a[0]) / 2) ** 2 +
    Math.cos(rad(a[0])) *
      Math.cos(rad(b[0])) *
      Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export function formatVehicleForSpeech(vehicleNumber) {
  const clean = String(vehicleNumber || "").trim().toUpperCase();
  if (!clean) return "";
  return clean
    .replace(/[-_]+/g, " ")
    .replace(/([A-Z])(?=[A-Z0-9])/g, "$1 ")
    .replace(/(\d)(?=[A-Z])/g, "$1 ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatSpokenAlert(distanceMeters, vehicleNumber, place = "") {
  const meters = Math.max(0, Math.round(Number(distanceMeters) || 0));
  const readableVehicle = formatVehicleForSpeech(vehicleNumber);
  const cleanPlace = String(place || "").trim();
  const parts = [`TrashBuddy is ${meters} meters away`];
  if (readableVehicle) parts.push(`vehicle number ${readableVehicle}`);
  if (cleanPlace) parts.push(`near ${cleanPlace}`);
  return `${parts.join(", ")}.`;
}

export function resolveAssignment(home, zones = DEFAULT_ZONES, current = {}) {
  if (current.manualOverride && current.assignedRiderId) {
    const manualZone = zones.find((z) => z.riderId === current.assignedRiderId);
    return {
      assignedRiderId: current.assignedRiderId,
      assignedRiderName: manualZone?.riderName || current.assignedRiderName || "Assigned Rider",
      assignedVehicleNumber:
        manualZone?.vehicleNumber || current.assignedVehicleNumber || "KA-01-1234",
      assignedZoneLabel: manualZone?.label || "Manual Override",
      assignmentMode: "admin",
      manualOverride: true,
    };
  }
  let best = null;
  for (const zone of zones) {
    if (!zone?.active) continue;
    const d = distance(home, zone.center);
    if (d <= zone.radiusMeters && (!best || d < best.d)) {
      best = { zone, d };
    }
  }
  if (!best) {
    return {
      assignedRiderId: null,
      assignedRiderName: "",
      assignedVehicleNumber: "",
      assignedZoneLabel: "Outside coverage",
      assignmentMode: "unassigned",
      manualOverride: false,
    };
  }
  return {
    assignedRiderId: best.zone.riderId,
    assignedRiderName: best.zone.riderName,
    assignedVehicleNumber: best.zone.vehicleNumber,
    assignedZoneLabel: best.zone.label,
    assignmentMode: "auto_geo",
    manualOverride: false,
  };
}

const initialAssignment = resolveAssignment(HOME, DEFAULT_ZONES);

export const initialState = {
  online: false,
  moving: false,
  paused: false,
  arrived: false,
  speed: 1,
  home: HOME,
  homeAddress: "123, Green Street, Bengaluru",
  truck: START,
  route: routeTo(START, HOME),
  step: 0,
  notifications: 0,
  calls: 0,
  push: true,
  autoVoice: false,
  spokenAlerts: true,
  callMode: "manual-selection",
  events: [],
  notice: false,
  call: false,
  phoneRole: "resident",
  zones: DEFAULT_ZONES,
  ...initialAssignment,
  riderStreets: [
    {
      id: "st-1",
      riderId: "rider-central-01",
      name: "Green Street",
      locality: "MG Road",
      collected: false,
    },
    {
      id: "st-2",
      riderId: "rider-central-01",
      name: "Church Street",
      locality: "MG Road",
      collected: false,
    },
    {
      id: "st-3",
      riderId: "rider-sg-palya",
      name: "4th Cross",
      locality: "SG Palya",
      collected: false,
    },
    {
      id: "st-4",
      riderId: "rider-sg-palya",
      name: "12th Main",
      locality: "SG Palya",
      collected: false,
    },
  ],
  serviceRequests: [
    {
      id: "REQ-101",
      category: "MISSED_COLLECTION",
      status: "open",
      severity: "medium",
      photoDataUrl: null,
      duplicateOf: null,
      latitude: HOME[0],
      longitude: HOME[1],
      description: "Dry waste bin was missed during the morning round.",
      street: "Green Street",
      locality: "MG Road",
      assignedRiderId: initialAssignment.assignedRiderId,
      resolutionNote: "",
      createdAt: "2026-12-06T08:15:00.000Z",
    },
  ],
  pendingVoiceAction: null,
  aiStats: {
    residentsCount: 42,
    ridersCount: 6,
  },
};

function log(s, msg, type = "info") {
  return {
    ...s,
    events: [
      ...s.events,
      {
        ts: new Date().toISOString(),
        time: new Date().toLocaleTimeString("en-GB"),
        msg,
        type,
      },
    ],
  };
}

function notify(s) {
  s = s.push
    ? log(
        { ...s, notice: true, notifications: s.notifications + 1 },
        "Waste Truck Nearby!",
        "warn",
      )
    : log(s, "Push notifications disabled; alert skipped.");
  return s.autoVoice ? voice(s) : s;
}

function voice(s) {
  return log(
    { ...s, calls: s.calls + 1, call: true },
    "Voice call triggered (simulated).",
    "warn",
  );
}

function reset(s) {
  return {
    ...s,
    truck: START,
    route: routeTo(START, s.home),
    step: 0,
    moving: false,
    paused: false,
    arrived: false,
    notice: false,
    call: false,
  };
}

export function reducer(s, a) {
  switch (a.type) {
    case "online":
      return log(
        { ...reset(s), online: !s.online },
        s.online
          ? "Truck went OFFLINE."
          : "Truck is now ONLINE at start position.",
        s.online ? "warn" : "success",
      );
    case "start":
      if (!s.online) return log(s, "Bring truck online first!", "error");
      if (s.moving) return s;
      return log(
        {
          ...s,
          moving: true,
          paused: false,
          arrived: false,
          step: 0,
          route: routeTo(s.truck, s.home),
        },
        "Truck started route towards user.",
        "success",
      );
    case "pause":
      return s.moving || s.paused
        ? log(
            { ...s, moving: !s.moving, paused: !s.paused },
            s.paused ? "Route resumed." : "Route paused.",
          )
        : s;
    case "reset":
      return log(reset(s), "Route reset to start position.");
    case "tick": {
      if (!s.moving) return s;
      if (s.step >= s.route.length)
        return log(
          { ...s, moving: false, arrived: true },
          "Truck arrived at resident location!",
          "success",
        );
      let next = { ...s, truck: s.route[s.step], step: s.step + 1 };
      if (s.step === s.route.length - 3) next = notify(next);
      return next;
    }
    case "speed":
      return { ...s, speed: a.value };
    case "location": {
      const assignment = resolveAssignment(a.value, s.zones, s);
      const nextRequests = s.serviceRequests.map((req) =>
        req.assignedRiderId == null &&
        ["open", "acknowledged", "in_progress"].includes(req.status) &&
        assignment.assignedRiderId
          ? { ...req, assignedRiderId: assignment.assignedRiderId }
          : req,
      );
      const assignText = assignment.assignedRiderId
        ? `${assignment.assignmentMode === "admin" ? "manual override" : "auto-assigned"} → ${assignment.assignedRiderName} (${assignment.assignedZoneLabel})`
        : "unassigned (outside coverage zones)";
      return log(
        {
          ...s,
          ...assignment,
          home: a.value,
          homeAddress: a.address || s.homeAddress,
          serviceRequests: nextRequests,
          route: routeTo(s.truck, a.value),
          step: 0,
          arrived: false,
        },
        `Location updated → ${a.address || "Custom coordinates"} (${a.value.join(", ")}) · ${assignText}`,
        "success",
      );
    }
    case "set_phone_role":
      return {
        ...s,
        phoneRole: a.role === "rider" ? "rider" : "resident",
        pendingVoiceAction: null,
      };
    case "set_manual_override": {
      if (!a.enabled) {
        const assignment = resolveAssignment(s.home, s.zones, {
          manualOverride: false,
        });
        return log(
          { ...s, ...assignment },
          `Switched to geo auto-assignment (${assignment.assignedZoneLabel}).`,
        );
      }
      const zone = s.zones.find((z) => z.riderId === a.riderId) || s.zones[0];
      const assignment = resolveAssignment(s.home, s.zones, {
        manualOverride: true,
        assignedRiderId: zone.riderId,
      });
      return log(
        { ...s, ...assignment },
        `Admin manual override → assigned to ${zone.riderName} (${zone.vehicleNumber}).`,
        "warn",
      );
    }
    case "prepare_voice_action":
      return log(
        { ...s, pendingVoiceAction: a.action },
        `AI prepared action (awaiting confirmation): ${a.action.summary}`,
      );
    case "cancel_voice_action":
      return log(
        { ...s, pendingVoiceAction: null },
        "AI action cancelled. Nothing saved.",
      );
    case "confirm_voice_action": {
      const pending = s.pendingVoiceAction;
      if (!pending) return s;
      if (pending.kind === "create_service_request") {
        const nextReq = {
          id: `REQ-${102 + s.serviceRequests.length}`,
          category: pending.payload.category || "MISSED_COLLECTION",
          status: "open",
          severity: pending.payload.severity || null,
          photoDataUrl: pending.payload.photoDataUrl || null,
          duplicateOf: pending.payload.duplicateOf || null,
          latitude: pending.payload.latitude ?? s.home[0],
          longitude: pending.payload.longitude ?? s.home[1],
          description: pending.payload.description,
          street: pending.payload.street || s.homeAddress,
          locality: pending.payload.locality || s.assignedZoneLabel,
          assignedRiderId: s.assignedRiderId,
          resolutionNote: "",
          createdAt: new Date().toISOString(),
        };
        return log(
          {
            ...s,
            pendingVoiceAction: null,
            serviceRequests: [nextReq, ...s.serviceRequests],
          },
          `Voice-confirmed report ${nextReq.id} created (${nextReq.assignedRiderId || "unassigned"}).`,
          "success",
        );
      }
      if (pending.kind === "complete_street") {
        return log(
          {
            ...s,
            pendingVoiceAction: null,
            riderStreets: s.riderStreets.map((st) =>
              st.id === pending.payload.streetId
                ? { ...st, collected: true, issue: false, issueReason: "" }
                : st,
            ),
          },
          `Rider confirmed street collection: ${pending.payload.streetName}.`,
          "success",
        );
      }
      if (pending.kind === "report_route_issue") {
        const reason = pending.payload.reason || "Route blocked";
        return log(
          {
            ...s,
            pendingVoiceAction: null,
            notice: true,
            notifications: s.notifications + 1,
            routeIssueNotice: `Collection skipped on ${pending.payload.streetName}: ${reason}`,
            riderStreets: s.riderStreets.map((st) =>
              st.id === pending.payload.streetId
                ? { ...st, collected: false, issue: true, issueReason: reason }
                : st,
            ),
          },
          `Rider logged route issue on ${pending.payload.streetName}: ${reason} (residents notified).`,
          "warn",
        );
      }
      if (pending.kind === "update_service_request") {
        return log(
          {
            ...s,
            pendingVoiceAction: null,
            serviceRequests: s.serviceRequests.map((req) =>
              req.id === pending.payload.requestId
                ? {
                    ...req,
                    status: pending.payload.status,
                    resolutionNote: pending.payload.note || req.resolutionNote,
                  }
                : req,
            ),
          },
          `Rider marked ${pending.payload.requestId} as ${pending.payload.status}.`,
          "success",
        );
      }
      return { ...s, pendingVoiceAction: null };
    }
    case "update_request_status":
      return log(
        {
          ...s,
          serviceRequests: s.serviceRequests.map((req) =>
            req.id === a.requestId
              ? {
                  ...req,
                  status: a.status,
                  resolutionNote: a.note ?? req.resolutionNote,
                }
              : req,
          ),
        },
        `Request ${a.requestId} updated → ${a.status}.`,
        "success",
      );
    case "notify":
      return notify(s);
    case "voice":
      return voice(s);
    case "close":
      return {
        ...s,
        [a.key]: false,
        ...(a.key === "notice" ? { routeIssueNotice: "" } : {}),
      };
    case "setting":
      return log({ ...s, [a.key]: a.value }, `${a.key} changed to ${a.value}.`);
    case "clear":
      return {
        ...s,
        events: [],
        notifications: 0,
        calls: 0,
        notice: false,
        call: false,
      };
    case "log":
      return log(s, a.msg, a.level);
    case "demo":
      return log(
        { ...reset(s), online: true, moving: true },
        "Full demo started.",
        "success",
      );
    case "nearby":
      return notify({
        ...s,
        online: true,
        moving: false,
        paused: false,
        arrived: false,
        truck: s.home.map((v) => v + 0.00045),
      });
    default:
      return s;
  }
}

export function metrics(s) {
  const progress = Math.round((s.step / s.route.length) * 100);
  const seconds = Math.floor(
    ((s.route.length - s.step) * delay(s.speed)) / 1000,
  );
  return {
    distance: distance(s.truck, s.home),
    progress,
    eta: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
    status: s.arrived
      ? "Arrived"
      : s.paused
        ? "Paused"
        : s.moving
          ? "En Route"
          : s.online
            ? "Online"
            : "Offline",
  };
}
