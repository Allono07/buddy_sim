import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  MapPin,
  Truck,
  LogOut,
  Moon,
  Bell,
  Phone,
  X,
  Power,
  Play,
  Pause,
  Home,
  Signal,
  BatteryFull,
  Sparkles,
  FileText,
  CheckCircle2,
} from "lucide-react";
import { Link } from "react-router-dom";
import OpsMap from "./OpsMap";
import PhoneAiAssistant from "./PhoneAiAssistant";
import { Status } from "./DashboardPanels";
import { distance, formatSpokenAlert } from "../simulation/engine";
import { useTheme } from "../Theme";

const PRESET_LOCATIONS = [
  { label: "Central", address: "123, Green Street, Bengaluru", lat: 12.9716, lng: 77.5946 },
  { label: "SG Palya", address: "4th Cross, SG Palya, Bengaluru", lat: 12.9335, lng: 77.6055 },
  { label: "Outside", address: "Outer Ring Road North", lat: 13.025, lng: 77.55 },
];

export default function ResidentAppPanel({ sim }) {
  const { state: s, dispatch: d } = sim;
  const [screen, setScreen] = useState(() =>
    localStorage.getItem("isLoggedIn") === "true" ? "home" : "login",
  );
  const [disclaimer, setDisclaimer] = useState(false);
  const [error, setError] = useState("");
  const [latInput, setLatInput] = useState(() => String(s.home[0]));
  const [lngInput, setLngInput] = useState(() => String(s.home[1]));
  const [addrInput, setAddrInput] = useState(() => s.homeAddress);
  const [dwellDismissedId, setDwellDismissedId] = useState(null);
  const [dwellReady, setDwellReady] = useState(false);
  const [notifFilter, setNotifFilter] = useState("all");
  const [detailNotif, setDetailNotif] = useState(null);
  const detailDialogRef = useRef(null);
  const clearNotifsDialogRef = useRef(null);
  const { toggle } = useTheme();

  const notificationHistory = s.notificationHistory || [];
  const unreadNotifs = notificationHistory.filter((n) => !n.read).length;

  useEffect(() => {
    const dialogs = [detailDialogRef.current, clearNotifsDialogRef.current].filter(Boolean);
    if (!dialogs.length || "closedBy" in HTMLDialogElement.prototype) return;
    const cleanups = dialogs.map((dlg) => {
      const outside = (e) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e) => { pressedOutside = outside(e); };
      const onUp = (e) => { if (pressedOutside && outside(e)) dlg.close(); };
      dlg.addEventListener("pointerdown", onDown);
      dlg.addEventListener("pointerup", onUp);
      return () => {
        dlg.removeEventListener("pointerdown", onDown);
        dlg.removeEventListener("pointerup", onUp);
      };
    });
    return () => cleanups.forEach((fn) => fn());
  }, []);

  function openNotificationsScreen() {
    setScreen("notifications");
    d({ type: "mark_notifications_read" });
  }

  function openNotifDetail(item) {
    setDetailNotif(item);
    requestAnimationFrame(() => {
      if (detailDialogRef.current && !detailDialogRef.current.open) {
        detailDialogRef.current.showModal();
      }
    });
  }

  const filteredNotifs = notificationHistory.filter((item) => {
    if (notifFilter === "updates") {
      return [
        "waste_admin_broadcast",
        "waste_collection_completed",
        "waste_route_issue",
        "service_request_update",
      ].includes(item.type);
    }
    if (notifFilter === "alerts") {
      return ["waste_collection_street_alert", "automated_call"].includes(item.type);
    }
    return true;
  });

  function formatSimNotifTime(iso) {
    if (!iso) return "";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    return dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  const isRiderMode = s.phoneRole === "rider";
  const activeRiderId = s.assignedRiderId || s.zones[0].riderId;
  const riderStreets = s.riderStreets.filter((st) => st.riderId === activeRiderId);
  const riderRequests = s.serviceRequests
    .filter(
      (req) =>
        req.assignedRiderId === activeRiderId &&
        ["open", "acknowledged", "in_progress"].includes(req.status),
    )
    .map((req) => {
      const coords =
        req.latitude != null && req.longitude != null
          ? [Number(req.latitude), Number(req.longitude)]
          : s.home;
      return { ...req, distanceMeters: Math.round(distance(s.truck, coords)) };
    })
    .sort((a, b) => (a.distanceMeters ?? 1e9) - (b.distanceMeters ?? 1e9));

  const dwellCandidate =
    isRiderMode && s.online && !s.moving
      ? riderRequests.find(
          (req) =>
            req.distanceMeters <= 80 && req.id !== dwellDismissedId,
        ) || null
      : null;

  useEffect(() => {
    setDwellReady(false);
    if (!dwellCandidate) return;
    const timer = setTimeout(() => setDwellReady(true), 2500);
    return () => clearTimeout(timer);
  }, [dwellCandidate?.id, s.online, s.moving]);

  function login() {
    localStorage.setItem("isLoggedIn", "true");
    setScreen("home");
    setDisclaimer(true);
    d({ type: "log", msg: "User logged in.", level: "success" });
  }

  function save(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const lat = Number(data.get("lat"));
    const lng = Number(data.get("lng"));
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      setError("Please enter valid coordinates.");
      return;
    }
    setError("");
    d({ type: "location", value: [lat, lng], address: data.get("address") });
    setScreen("home");
  }

  const spokenPreview = formatSpokenAlert(
    Math.round(sim.distance),
    s.assignedVehicleNumber || "KA-01-1234",
    s.assignedZoneLabel,
  );

  return (
    <section className="resident">
      <div className="resident-label">
        <span className="small-label">
          {isRiderMode ? "RIDER APP" : "RESIDENT APP"}
        </span>
        {screen !== "login" ? (
          <div
            className="role-switcher"
            role="tablist"
            aria-label="App preview mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isRiderMode}
              className={!isRiderMode ? "active" : ""}
              onClick={() => {
                d({ type: "set_phone_role", role: "resident" });
                setScreen("home");
              }}
            >
              Resident
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRiderMode}
              className={isRiderMode ? "active" : ""}
              onClick={() => {
                d({ type: "set_phone_role", role: "rider" });
                setScreen("home");
              }}
            >
              Rider
            </button>
          </div>
        ) : (
          <span>LIVE PREVIEW</span>
        )}
      </div>
      <div className="phone">
        <div className="phone-status">
          <span>9:41</span>
          <span className="island" />
          <span className="flex gap-1">
            <Signal size={13} />
            <BatteryFull size={17} />
          </span>
        </div>
        <div className="phone-content">
          <div className="phone-nav">
            <Link to="/" aria-label="Home">
              <Home size={18} />
            </Link>
            <span>{isRiderMode ? "TrashBuddy Rider" : "Trash Buddy"}</span>
            <button aria-label="Toggle resident theme" onClick={toggle}>
              <Moon size={17} />
            </button>
          </div>
          {screen === "login" ? (
            <div className="login">
              <img
                src="/assets/images/trash_buddy.png"
                alt="Trash Buddy mascot"
              />
              <h2>Trash Buddy</h2>
              <p>Be a smarter citizen</p>
              <button className="button primary full" onClick={login}>
                Get Started <ArrowLeft className="rotate-180" size={17} />
              </button>
              <small>A little heads-up. A better everyday.</small>
            </div>
          ) : (
            <>
              {screen === "home" ? (
                isRiderMode ? (
                  <div className="phone-section">
                    <div className="resident-welcome" style={{ padding: "4px 0 10px" }}>
                      <div>
                        <small>Assigned Rider</small>
                        <h2>{s.assignedRiderName || "Allen Thomson"}</h2>
                      </div>
                      <span className="sim-chip">{s.assignedVehicleNumber || "KA-01-1234"}</span>
                    </div>
                    <div className="pickup" style={{ margin: "0 0 12px" }}>
                      <div className="flex justify-between items-center" style={{ marginBottom: 8 }}>
                        <span className="small-label">RIDER TRACKING</span>
                        <Status sim={sim} />
                      </div>
                      <div style={{ display: "grid", gap: 8 }}>
                        <button
                          type="button"
                          className={`button full ${s.online ? "" : "primary"}`}
                          onClick={() => d({ type: "online" })}
                        >
                          <Power size={15} />
                          {s.online
                            ? "Turn Off Location Tracking"
                            : "Turn On Location Tracking"}
                        </button>
                        <button
                          type="button"
                          className="button primary full"
                          disabled={!s.online}
                          onClick={() =>
                            d({ type: s.moving || s.paused ? "pause" : "start" })
                          }
                        >
                          {s.moving ? <Pause size={15} /> : <Play size={15} />}
                          {s.moving
                            ? "Pause Journey"
                            : s.paused
                              ? "Resume Journey"
                              : "Start Journey"}
                        </button>
                      </div>
                    </div>
                    <div className="quick-actions" style={{ marginBottom: 14 }}>
                      <button onClick={() => setScreen("ai")}>
                        <Sparkles size={20} />
                        <strong>Rider Voice AI</strong>
                        <small>Hands-free field</small>
                      </button>
                      <button onClick={() => setScreen("rider_requests")}>
                        <FileText size={20} />
                        <strong>Pending Requests</strong>
                        <small>{riderRequests.length} assigned</small>
                      </button>
                    </div>
                    {dwellReady && dwellCandidate && (
                      <div className="ai-confirm-card" role="status" style={{ marginBottom: 12 }}>
                        <strong>
                          Stopped near {dwellCandidate.id} ({dwellCandidate.distanceMeters} m) — Mark resolved?
                        </strong>
                        <p>{dwellCandidate.street}: {dwellCandidate.description}</p>
                        <div className="ai-confirm-actions">
                          <button
                            type="button"
                            className="button"
                            onClick={() => setDwellDismissedId(dwellCandidate.id)}
                          >
                            Dismiss
                          </button>
                          <button
                            type="button"
                            className="button primary"
                            onClick={() =>
                              d({
                                type: "update_request_status",
                                requestId: dwellCandidate.id,
                                status: "resolved",
                                note: "Resolved on dwell auto-prompt",
                              })
                            }
                          >
                            <CheckCircle2 size={13} /> Mark resolved
                          </button>
                        </div>
                      </div>
                    )}
                    <h3>Assigned Streets ({s.assignedZoneLabel})</h3>
                    <div className="phone-list">
                      {riderStreets.map((st) => (
                        <div className="phone-list-item" key={st.id}>
                          <div>
                            <strong>{st.name}</strong>
                            <small>{st.issue ? `Skipped: ${st.issueReason}` : st.locality}</small>
                          </div>
                          <span className={`sim-chip ${st.collected ? "on" : st.issue ? "warn" : ""}`}>
                            {st.collected ? "Collected" : st.issue ? "Skipped" : "Pending"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="resident-welcome">
                      <div>
                        <small>Welcome back,</small>
                        <h2>Bob!</h2>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="phone-notif-btn"
                          aria-label={unreadNotifs > 0 ? `Notifications, ${unreadNotifs} unread` : "Notifications"}
                          onClick={openNotificationsScreen}
                        >
                          <Bell size={14} aria-hidden="true" />
                          {unreadNotifs > 0 && (
                            <span className="phone-notif-badge">{unreadNotifs > 99 ? "99+" : unreadNotifs}</span>
                          )}
                        </button>
                        <button
                          type="button"
                          className="ai-chip"
                          aria-label="Talk to TrashBuddy"
                          onClick={() => setScreen("ai")}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            padding: "6px 10px",
                          }}
                        >
                          <Sparkles size={13} /> AI
                        </button>
                        <button
                          className="icon-button"
                          aria-label="Logout"
                          onClick={() => {
                            localStorage.removeItem("isLoggedIn");
                            setScreen("login");
                          }}
                        >
                          <LogOut size={16} />
                        </button>
                      </div>
                    </div>
                    <div className="pickup">
                      <span className="small-label">YOUR NEXT COLLECTION</span>
                      <div className="flex justify-between items-center">
                        <h3>
                          {s.arrived
                            ? "Your truck is here."
                            : s.online
                              ? "On the way to a cleaner day."
                              : "A cleaner day starts with you."}
                        </h3>
                        <img
                          src="/assets/images/rider_app.png"
                          alt="Waste truck"
                        />
                      </div>
                      <Status sim={sim} />
                    </div>
                    <div className="phone-section">
                      <div className="flex justify-between">
                        <h3>Your Location</h3>
                        <MapPin size={16} />
                      </div>
                      <OpsMap sim={sim} compact />
                      <small className="registered">
                        <span className="live-dot" />
                        {s.assignedRiderId
                          ? `${s.assignmentMode === "admin" ? "Manual override" : "Auto geo"} · ${s.assignedVehicleNumber} (${s.assignedZoneLabel})`
                          : "Outside rider coverage zone"}
                      </small>
                      <h3>Quick Actions</h3>
                      <div className="quick-actions">
                        <button
                          onClick={() => {
                            setLatInput(String(s.home[0]));
                            setLngInput(String(s.home[1]));
                            setAddrInput(s.homeAddress);
                            setScreen("location");
                          }}
                        >
                          <MapPin size={21} />
                          <strong>Update Location</strong>
                          <small>Set your home</small>
                        </button>
                        <button onClick={() => setScreen("tracking")}>
                          <Truck size={21} />
                          <strong>Track Vehicle</strong>
                          <small>Live status</small>
                        </button>
                        <button onClick={() => setScreen("reports")}>
                          <FileText size={21} />
                          <strong>My reports</strong>
                          <small>{s.serviceRequests.length} submitted</small>
                        </button>
                        <button onClick={openNotificationsScreen}>
                          <Bell size={21} />
                          <strong>Notifications</strong>
                          <small>{notificationHistory.length} updates</small>
                        </button>
                      </div>
                    </div>
                  </>
                )
              ) : (
                <div className="phone-section">
                  <div className="sim-notif-toolbar">
                    <button className="back" onClick={() => setScreen("home")}>
                      <ArrowLeft size={16} />{" "}
                      {screen === "location"
                        ? "Update Location"
                        : screen === "tracking"
                          ? "Live Tracking"
                          : screen === "ai"
                            ? isRiderMode
                              ? "Rider Voice AI"
                              : "Talk to TrashBuddy"
                            : screen === "notifications"
                              ? "Notifications & status"
                              : screen === "reports"
                                ? "My reports"
                                : "Pending Requests"}
                    </button>
                    {screen === "notifications" && notificationHistory.length > 0 && (
                      <button
                        type="button"
                        className="ai-chip"
                        onClick={() => {
                          if (clearNotifsDialogRef.current && !clearNotifsDialogRef.current.open) {
                            clearNotifsDialogRef.current.showModal();
                          }
                        }}
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  {screen === "location" ? (
                    <>
                      <OpsMap sim={sim} compact />
                      <div className="preset-pills">
                        {PRESET_LOCATIONS.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            className="ai-chip"
                            onClick={() => {
                              setAddrInput(p.address);
                              setLatInput(String(p.lat));
                              setLngInput(String(p.lng));
                            }}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <form onSubmit={save} className="location-form">
                        <label className="field">
                          Address
                          <input
                            name="address"
                            value={addrInput}
                            onChange={(e) => setAddrInput(e.target.value)}
                          />
                        </label>
                        <label className="field">
                          Latitude
                          <input
                            name="lat"
                            type="number"
                            step="any"
                            min="-90"
                            max="90"
                            value={latInput}
                            onChange={(e) => setLatInput(e.target.value)}
                            required
                          />
                        </label>
                        <label className="field">
                          Longitude
                          <input
                            name="lng"
                            type="number"
                            step="any"
                            min="-180"
                            max="180"
                            value={lngInput}
                            onChange={(e) => setLngInput(e.target.value)}
                            required
                          />
                        </label>
                        <p role="alert">{error}</p>
                        <button className="button primary full">
                          Confirm Location
                        </button>
                      </form>
                    </>
                  ) : screen === "tracking" ? (
                    <>
                      <OpsMap sim={sim} compact />
                      <div className="driver">
                        <Truck />
                        <strong>
                          Rider: {s.assignedRiderName || "Unassigned"}
                        </strong>
                        <small>
                          Vehicle: {s.assignedVehicleNumber || "Outside zone"}
                        </small>
                        <Status sim={sim} />
                        <p>
                          {s.online
                            ? sim.distance < 30
                              ? "Arrived"
                              : `${Math.round(sim.distance)}m away`
                            : "Rider Offline"}
                        </p>
                      </div>
                    </>
                  ) : screen === "ai" ? (
                    <PhoneAiAssistant sim={sim} role={s.phoneRole} />
                  ) : screen === "notifications" ? (
                    <>
                      <div className="sim-notif-status">
                        <span className="small-label">TODAY&apos;S SERVICE STATUS</span>
                        <strong>
                          {!s.assignedRiderId
                            ? "No vehicle assigned yet"
                            : s.arrived
                              ? "Collected / vehicle arrived today"
                              : s.online
                                ? `Vehicle active nearby · ${Math.round(sim.distance)} m (${sim.eta})`
                                : "Scheduled · 8:15 AM – 8:35 AM"}
                        </strong>
                        {s.assignedRiderId && (
                          <small>
                            Assigned: {s.assignedVehicleNumber || "KA-01-1234"} • {s.assignedRiderName || "Assigned Rider"}
                          </small>
                        )}
                        <div className="ai-confirm-actions">
                          <button
                            type="button"
                            className="button"
                            onClick={() => setScreen("reports")}
                          >
                            My reports ({s.serviceRequests.length})
                          </button>
                          <button
                            type="button"
                            className="button primary"
                            onClick={() => d({ type: "send_dummy_broadcast" })}
                          >
                            Simulate broadcast
                          </button>
                        </div>
                      </div>
                      <div
                        className="sim-notif-tabs"
                        role="tablist"
                        aria-label="Filter simulated notifications"
                        onKeyDown={(e) => {
                          const tabs = ["all", "updates", "alerts"];
                          const cur = tabs.indexOf(notifFilter);
                          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                            e.preventDefault();
                            const nxt = e.key === "ArrowRight" ? (cur + 1) % tabs.length : (cur - 1 + tabs.length) % tabs.length;
                            setNotifFilter(tabs[nxt]);
                            e.currentTarget.querySelectorAll('[role="tab"]')[nxt]?.focus();
                          }
                        }}
                      >
                        {[
                          ["all", "All"],
                          ["updates", "Updates & Broadcasts"],
                          ["alerts", "Vehicle Alerts"],
                        ].map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={notifFilter === id}
                            tabIndex={notifFilter === id ? 0 : -1}
                            onClick={() => setNotifFilter(id)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {filteredNotifs.length === 0 ? (
                        <div className="phone-list-item column">
                          <strong>No notifications yet</strong>
                          <p>Use Simulate broadcast, Truck Controls, or Force Notification to add live dummy alerts.</p>
                        </div>
                      ) : (
                        <div className="phone-list">
                          {filteredNotifs.map((n) => (
                            <div className="phone-list-item sim-notif-card" key={n.id}>
                              <button
                                type="button"
                                className="sim-notif-main"
                                onClick={() => openNotifDetail(n)}
                              >
                                <div className="flex items-center gap-1 flex-wrap">
                                  <span className="sim-chip on">{n.categoryLabel}</span>
                                  <span className="sim-chip">{n.statusLabel}</span>
                                  {n.createdAt && <small>{formatSimNotifTime(n.createdAt)}</small>}
                                </div>
                                <strong>{n.title}</strong>
                                {n.body && <p>{n.body}</p>}
                                {n.street && <small>📍 {n.street}</small>}
                              </button>
                              <button
                                type="button"
                                className="sim-notif-remove"
                                aria-label={`Remove notification: ${n.title}`}
                                onClick={() => d({ type: "remove_notification", id: n.id })}
                              >
                                <X size={13} aria-hidden="true" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="phone-list">
                      {(isRiderMode ? riderRequests : s.serviceRequests).map((req) => (
                        <div className="phone-list-item column" key={req.id}>
                          <div className="phone-list-top">
                            <strong>{req.id} · {req.street}</strong>
                            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                              {req.distanceMeters != null && isRiderMode && (
                                <span className="sim-chip">{req.distanceMeters}m</span>
                              )}
                              {req.severity && (
                                <span className="sim-chip warn">{req.severity}</span>
                              )}
                              <span className={`sim-chip ${req.status}`}>
                                {req.status.replace("_", " ")}
                              </span>
                            </div>
                          </div>
                          <p>{req.description}</p>
                          {req.duplicateOf && (
                            <small>Linked to nearby report {req.duplicateOf}</small>
                          )}
                          {req.photoDataUrl && (
                            <img
                              src={req.photoDataUrl}
                              alt="Reported issue"
                              className="sim-report-thumb"
                            />
                          )}
                          {req.resolutionNote && (
                            <small>Note: {req.resolutionNote}</small>
                          )}
                          {isRiderMode && req.status !== "resolved" && (
                            <div className="ai-confirm-actions">
                              {req.status !== "in_progress" && (
                                <button
                                  type="button"
                                  className="button"
                                  onClick={() =>
                                    d({
                                      type: "update_request_status",
                                      requestId: req.id,
                                      status: "in_progress",
                                      note: "On the way",
                                    })
                                  }
                                >
                                  In progress
                                </button>
                              )}
                              <button
                                type="button"
                                className="button primary"
                                onClick={() =>
                                  d({
                                    type: "update_request_status",
                                    requestId: req.id,
                                    status: "resolved",
                                    note: "Resolved by rider",
                                  })
                                }
                              >
                                <CheckCircle2 size={13} /> Mark resolved
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

            </>
          )}
          <AnimatePresence>
            {disclaimer && (
              <motion.div
                className="phone-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <div role="dialog" aria-label="Simulation Mode">
                  <span className="eyebrow">JUST A LITTLE DEMO</span>
                  <h3>Simulation Mode</h3>
                  <p>
                    This is a demo dashboard. No real user data is tracked or
                    stored.
                  </p>
                  <button
                    autoFocus
                    className="button primary full"
                    onClick={() => setDisclaimer(false)}
                  >
                    Got it!
                  </button>
                </div>
              </motion.div>
            )}
            {(s.notice || s.call) && (
              <motion.div
                className="phone-alert"
                role="status"
                initial={{ opacity: 0, y: -25 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
              >
                {s.call ? <Phone size={20} /> : <Bell size={20} />}
                <div>
                  <strong>
                    {s.call
                      ? "Voice Call (Simulated)"
                      : s.broadcastNotice
                        ? s.broadcastNotice.title
                        : s.routeIssueNotice
                          ? "Collection Route Update"
                          : "Waste Truck Nearby!"}
                  </strong>
                  <p>
                    {s.broadcastNotice
                      ? s.broadcastNotice.body
                      : s.routeIssueNotice
                        ? s.routeIssueNotice
                        : s.call || s.spokenAlerts
                          ? spokenPreview
                          : "The collection truck is approaching your location."}
                  </p>
                </div>
                <button
                  aria-label="Dismiss alert"
                  onClick={() =>
                    d({ type: "close", key: s.call ? "call" : "notice" })
                  }
                >
                  <X size={16} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div className="home-indicator" />
      </div>
      <p className="phone-footnote">
        A smarter citizen. A cleaner neighbourhood.
      </p>
      <dialog
        ref={detailDialogRef}
        className="sim-dialog"
        closedby="any"
        aria-labelledby="simNotifDetailTitle"
      >
        <form method="dialog">
          <div className="flex gap-2">
            <span className="sim-chip on">{detailNotif?.categoryLabel || "Update"}</span>
            <span className="sim-chip">{detailNotif?.statusLabel || "Delivered"}</span>
          </div>
          <h1 id="simNotifDetailTitle">{detailNotif?.title || "Notification"}</h1>
          {detailNotif?.street && <small>Location: {detailNotif.street}</small>}
          <p>{detailNotif?.body || "No additional details."}</p>
          {detailNotif?.reason && detailNotif.reason !== detailNotif.body && (
            <p>Note: {detailNotif.reason}</p>
          )}
          <div className="sim-dialog-actions">
            <button
              type="button"
              className="button"
              onClick={() => {
                const target = detailNotif;
                detailDialogRef.current?.close();
                if (target) d({ type: "remove_notification", id: target.id });
              }}
            >
              Remove
            </button>
            <button type="submit" className="button primary">
              Close
            </button>
          </div>
        </form>
      </dialog>
      <dialog
        ref={clearNotifsDialogRef}
        className="sim-dialog"
        closedby="any"
        aria-labelledby="simClearNotifsTitle"
        aria-describedby="simClearNotifsDesc"
      >
        <form method="dialog">
          <h1 id="simClearNotifsTitle">Clear all notifications?</h1>
          <p id="simClearNotifsDesc">
            Removes all current dummy notifications from the simulated resident inbox. New alerts will still appear here.
          </p>
          <div className="sim-dialog-actions">
            <button type="submit" className="button" autoFocus>
              Cancel
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => {
                clearNotifsDialogRef.current?.close();
                d({ type: "clear_notifications" });
              }}
            >
              Clear all
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
