import { distance } from "./engine.js";

const BACKEND_URL_KEY = "tb_sim_backend_url";

export function getSimBackendUrl() {
  try {
    const saved = localStorage.getItem(BACKEND_URL_KEY);
    if (saved && saved.trim()) return saved.trim().replace(/\/+$/, "");
  } catch {
    /* ignore storage errors in Node tests */
  }
  return (
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_BASE_URL) ||
    "https://beta.trashbuddy.in"
  ).replace(/\/+$/, "");
}

export function setSimBackendUrl(url) {
  const clean = String(url || "").trim().replace(/\/+$/, "");
  try {
    if (clean) localStorage.setItem(BACKEND_URL_KEY, clean);
    else localStorage.removeItem(BACKEND_URL_KEY);
  } catch {
    /* ignore */
  }
  return getSimBackendUrl();
}

export function snapshotSimState(s) {
  return {
    online: s.online,
    arrived: s.arrived,
    home: s.home,
    homeAddress: s.homeAddress,
    truck: s.truck,
    assignedRiderId: s.assignedRiderId,
    assignedRiderName: s.assignedRiderName,
    assignedVehicleNumber: s.assignedVehicleNumber,
    assignedZoneLabel: s.assignedZoneLabel,
    assignmentMode: s.assignmentMode,
    notifications: s.notifications,
    calls: s.calls,
    zones: s.zones,
    riderStreets: s.riderStreets,
    serviceRequests: s.serviceRequests,
    pendingVoiceAction: s.pendingVoiceAction,
    aiStats: s.aiStats,
  };
}

export async function sendSimGeminiChat({
  role,
  prompt,
  simState,
  backendUrl = getSimBackendUrl(),
}) {
  const response = await fetch(`${backendUrl}/api/public/sim-ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      role,
      prompt,
      simState: snapshotSimState(simState),
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      body.message || `Gemini backend returned ${response.status}`,
    );
  }
  return body.data;
}

export async function triageSimPhoto({
  imageBase64,
  mimeType = "image/jpeg",
  notes = "",
  simState,
  backendUrl = getSimBackendUrl(),
}) {
  const response = await fetch(`${backendUrl}/api/public/sim-ai/triage-photo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageBase64,
      mimeType,
      notes,
      simState: snapshotSimState(simState),
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      body.message || `Gemini photo triage failed (${response.status})`,
    );
  }
  return body.data;
}

/**
 * Executes a Gemini Live tool call against live simulation state and dispatches
 * matching Redux/reducer actions so voice updates sync with the UI.
 */
export function executeSimLiveToolCall(role, name, args = {}, getState, dispatch) {
  const s = getState();
  const riderId = s.assignedRiderId || s.zones[0]?.riderId || "rider-central-01";

  if (role === "resident" && name === "getVehicleStatus") {
    const d = Math.round(distance(s.truck, s.home));
    return {
      assigned: Boolean(s.assignedRiderId),
      assignmentMode: s.assignmentMode,
      zone: s.assignedZoneLabel,
      vehicle: s.assignedRiderId
        ? {
            riderId: s.assignedRiderId,
            riderName: s.assignedRiderName,
            vehicleNumber: s.assignedVehicleNumber,
          }
        : null,
      online: s.online,
      arrived: s.arrived,
      distanceMeters: s.online ? d : null,
      resident: { latitude: s.home[0], longitude: s.home[1], street: s.homeAddress },
      location: s.online ? { latitude: s.truck[0], longitude: s.truck[1] } : null,
    };
  }

  if (role === "resident" && name === "getPredictedArrival") {
    const d = Math.round(distance(s.truck, s.home));
    const speedKmh = s.online ? 16 : null;
    const estimatedMinutes = s.online
      ? (s.arrived || d <= 40 ? 1 : Math.max(1, Math.round(d / (16 / 3.6) / 60)))
      : null;
    const vehicle = s.assignedVehicleNumber || "Assigned vehicle";
    return {
      assigned: Boolean(s.assignedRiderId),
      online: s.online,
      distanceMeters: s.online ? d : null,
      speedKmh,
      estimatedMinutes,
      historicalWindow: { sampleCount: 12, scope: "street", label: "8:15 AM – 8:35 AM" },
      summary: !s.assignedRiderId
        ? "Outside active coverage zones."
        : s.online
          ? `${vehicle} is ${d} m away (~${estimatedMinutes} min at ~16 km/h). Typical window: 8:15 AM – 8:35 AM.`
          : `${vehicle} is offline. Typical window: 8:15 AM – 8:35 AM.`,
    };
  }

  if (role === "resident" && name === "getMyReports") {
    return { count: s.serviceRequests.length, requests: s.serviceRequests };
  }

  if (role === "resident" && name === "prepareMissedCollectionReport") {
    const description = String(args.description || "").trim();
    if (description.length < 3) {
      return { error: "Describe the missed collection in at least 3 characters." };
    }
    const street = String(args.streetName || s.homeAddress);
    const locality = String(args.locality || s.assignedZoneLabel || "Bengaluru");
    const summary = `Missed collection report: ${description} (${street})`;
    dispatch({
      type: "prepare_voice_action",
      action: {
        kind: "create_service_request",
        summary,
        payload: { description, street, locality },
      },
    });
    return { requiresConfirmation: true, confirmationId: "sim-pending", summary };
  }

  if (role === "rider" && name === "getAssignedRoute") {
    const streets = s.riderStreets.filter((st) => st.riderId === riderId);
    return { count: streets.length, streets };
  }

  if (role === "rider" && name === "getPendingRequests") {
    const requests = s.serviceRequests
      .filter(
        (r) =>
          r.assignedRiderId === riderId &&
          ["open", "acknowledged", "in_progress"].includes(r.status),
      )
      .map((r) => {
        const coords =
          r.latitude != null && r.longitude != null
            ? [Number(r.latitude), Number(r.longitude)]
            : s.home;
        return { ...r, distanceMeters: Math.round(distance(s.truck, coords)) };
      })
      .sort((a, b) => (a.distanceMeters ?? 1e9) - (b.distanceMeters ?? 1e9));
    return { count: requests.length, requests };
  }

  if (role === "rider" && name === "prepareRouteIssue") {
    const street = s.riderStreets.find(
      (st) => st.id === String(args.streetId || "") && st.riderId === riderId,
    );
    if (!street) return { error: "Street is not assigned to this rider." };
    const reason = String(args.reason || "").trim();
    if (reason.length < 3) return { error: "Provide a short reason for skipping this street." };
    const summary = `Skip ${street.name}, ${street.locality} (${reason}) and notify residents`;
    dispatch({
      type: "prepare_voice_action",
      action: {
        kind: "report_route_issue",
        summary,
        payload: { streetId: street.id, streetName: street.name, reason },
      },
    });
    return { requiresConfirmation: true, confirmationId: "sim-pending", summary };
  }

  if (role === "rider" && name === "prepareCollectionStatusUpdate") {
    const street = s.riderStreets.find(
      (st) => st.id === String(args.streetId || "") && st.riderId === riderId,
    );
    if (!street) return { error: "Street is not assigned to this rider." };
    const summary = `Mark ${street.name}, ${street.locality} as collected`;
    dispatch({
      type: "prepare_voice_action",
      action: {
        kind: "complete_street",
        summary,
        payload: { streetId: street.id, streetName: street.name, note: args.note || "" },
      },
    });
    return { requiresConfirmation: true, confirmationId: "sim-pending", summary };
  }

  if (role === "rider" && name === "prepareServiceRequestStatusUpdate") {
    const status = String(args.status || "").trim().toLowerCase();
    if (!["in_progress", "resolved"].includes(status)) {
      return { error: "Status must be in_progress or resolved." };
    }
    const reqRow = s.serviceRequests.find(
      (r) => r.id === String(args.requestId || "") && r.assignedRiderId === riderId,
    );
    if (!reqRow) return { error: "Pending request not found for this rider." };
    const summary = `Mark ${reqRow.id} (${reqRow.street}) as ${status.replace("_", " ")}`;
    dispatch({
      type: "prepare_voice_action",
      action: {
        kind: "update_service_request",
        summary,
        payload: { requestId: reqRow.id, status, note: args.note || "" },
      },
    });
    return { requiresConfirmation: true, confirmationId: "sim-pending", summary };
  }

  if (name === "confirmPreparedAction") {
    if (!s.pendingVoiceAction) {
      return { error: "No pending action to confirm." };
    }
    const summary = s.pendingVoiceAction.summary;
    dispatch({ type: "confirm_voice_action" });
    return { saved: true, confirmedAction: summary };
  }

  if (name === "cancelPreparedAction") {
    dispatch({ type: "cancel_voice_action" });
    return { cancelled: true };
  }

  if (role === "admin" && name === "getAdminAnalytics") {
    const byStatus = { open: 0, acknowledged: 0, in_progress: 0, resolved: 0, rejected: 0 };
    for (const r of s.serviceRequests) {
      if (r.status in byStatus) byStatus[r.status] += 1;
    }
    return {
      totalUsers: s.aiStats.residentsCount + s.aiStats.ridersCount,
      residents: { total: s.aiStats.residentsCount, zone: s.assignedZoneLabel },
      riders: { total: s.aiStats.ridersCount, onlineNow: s.online ? 1 : 0 },
      coverage: { activeZones: s.zones.filter((z) => z.active).length },
      serviceRequests: { total: s.serviceRequests.length, byStatus },
    };
  }

  return { error: `Unknown or disallowed tool: ${name}` };
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function resampleFloat(input, fromRate, toRate) {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const length = Math.floor(input.length / ratio);
  const output = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(Math.floor((i + 1) * ratio), input.length);
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    output[i] = sum / Math.max(1, end - start);
  }
  return output;
}

function pcm16Base64(floatSamples) {
  const pcm = new Int16Array(floatSamples.length);
  for (let i = 0; i < floatSamples.length; i++) {
    const sample = Math.max(-1, Math.min(1, floatSamples[i]));
    pcm[i] = sample < 0 ? sample * 32768 : sample * 32767;
  }
  return bytesToBase64(new Uint8Array(pcm.buffer));
}

function base64PcmToFloat(base64) {
  const raw = atob(base64);
  const pcm = new Int16Array(raw.length / 2);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = ((raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8)) << 16) >> 16;
  }
  const samples = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
  return samples;
}

export class SimGeminiLiveClient {
  constructor({ role, getState, dispatch, onStatus, onTranscript, onTool }) {
    this.role = role;
    this.getState = getState;
    this.dispatch = dispatch;
    this.onStatus = onStatus;
    this.onTranscript = onTranscript;
    this.onTool = onTool;
    this.socket = null;
    this.stream = null;
    this.context = null;
    this.processor = null;
    this.source = null;
    this.sources = [];
    this.nextPlayAt = 0;
    this.closed = false;
  }

  async start(backendUrl = getSimBackendUrl()) {
    this.closed = false;
    this.onStatus("connecting", "Requesting Gemini Live session…");
    const sessionResp = await fetch(`${backendUrl}/api/public/sim-ai/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: this.role }),
    });
    const sessionBody = await sessionResp.json().catch(() => ({}));
    if (!sessionResp.ok || !sessionBody.data?.token) {
      throw new Error(
        sessionBody.message ||
          `Could not start Gemini Live session (${sessionResp.status})`,
      );
    }
    const { token, setup } = sessionBody.data;

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone access is not available in this browser.");
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.context = new AudioCtx();
    if (this.context.state === "suspended") await this.context.resume();

    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`;
    this.socket = new WebSocket(wsUrl);
    this.socket.binaryType = "arraybuffer";

    this.socket.onopen = () => {
      if (this.closed) return;
      this.onStatus("connecting", "Negotiating Gemini Live setup…");
      this.socket.send(JSON.stringify({ setup }));
    };

    this.socket.onmessage = async (event) => {
      if (this.closed) return;
      const text =
        typeof event.data === "string"
          ? event.data
          : new TextDecoder().decode(event.data);
      let message;
      try {
        message = JSON.parse(text);
      } catch {
        return;
      }

      if (message.error) {
        this.onStatus("error", message.error.message || "Gemini rejected session.");
        this.stop();
        return;
      }
      if (message.setupComplete != null) {
        this.startMicStreaming();
        this.onStatus("listening", "Listening · speak naturally");
      }
      const sc = message.serverContent;
      if (sc) {
        if (sc.inputTranscription?.text) {
          this.onTranscript("You", sc.inputTranscription.text, Boolean(sc.inputTranscription.finished));
        }
        if (sc.outputTranscription?.text) {
          this.onStatus("speaking", "TrashBuddy speaking · interrupt anytime");
          this.onTranscript("TrashBuddy", sc.outputTranscription.text, false);
        }
        const parts = sc.modelTurn?.parts || [];
        for (const p of parts) {
          if (p.inlineData?.data) {
            this.onStatus("speaking", "TrashBuddy speaking · interrupt anytime");
            this.queueAudio(p.inlineData.data, p.inlineData.mimeType);
          }
        }
        if (sc.interrupted) {
          this.stopPlayback();
          this.onStatus("listening", "Listening · speak naturally");
        } else if (sc.turnComplete) {
          this.onStatus("listening", "Listening · speak naturally");
        }
      }

      if (Array.isArray(message.toolCall?.functionCalls)) {
        const responses = [];
        for (const call of message.toolCall.functionCalls) {
          const result = executeSimLiveToolCall(
            this.role,
            call.name,
            call.args || {},
            this.getState,
            this.dispatch,
          );
          this.onTool?.(call.name, result);
          responses.push({
            id: call.id || "",
            name: call.name,
            response: result,
          });
        }
        if (this.socket?.readyState === WebSocket.OPEN) {
          this.socket.send(
            JSON.stringify({ toolResponse: { functionResponses: responses } }),
          );
        }
      }
    };

    this.socket.onerror = () => {
      if (!this.closed) {
        this.onStatus("error", "Gemini Live WebSocket connection failed.");
        this.stop();
      }
    };
    this.socket.onclose = (ev) => {
      if (!this.closed) {
        const msg =
          ev.code === 1000 || ev.code === 1001
            ? "Voice session ended."
            : `Voice session closed (code ${ev.code}${ev.reason ? `: ${ev.reason}` : ""})`;
        this.onStatus(ev.code === 1000 ? "stopped" : "error", msg);
        this.stop(true);
      }
    };
  }

  startMicStreaming() {
    if (!this.context || !this.stream) return;
    this.source = this.context.createMediaStreamSource(this.stream);
    this.processor = this.context.createScriptProcessor(4096, 1, 1);
    const mute = this.context.createGain();
    mute.gain.value = 0;
    this.processor.onaudioprocess = (ev) => {
      if (this.closed || this.socket?.readyState !== WebSocket.OPEN) return;
      const samples = resampleFloat(
        ev.inputBuffer.getChannelData(0),
        this.context.sampleRate,
        16000,
      );
      if (!samples.length) return;
      this.socket.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              data: pcm16Base64(samples),
              mimeType: "audio/pcm;rate=16000",
            },
          },
        }),
      );
    };
    this.source.connect(this.processor);
    this.processor.connect(mute);
    mute.connect(this.context.destination);
  }

  queueAudio(base64, mimeType) {
    if (!this.context) return;
    const match = String(mimeType || "").match(/rate=(\d+)/i);
    const rate = Number(match?.[1]) || 24000;
    const samples = base64PcmToFloat(base64);
    const buffer = this.context.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const node = this.context.createBufferSource();
    node.buffer = buffer;
    node.connect(this.context.destination);
    const start = Math.max(this.context.currentTime + 0.03, this.nextPlayAt);
    node.start(start);
    this.nextPlayAt = start + buffer.duration;
    this.sources.push(node);
    node.onended = () => {
      this.sources = this.sources.filter((item) => item !== node);
    };
  }

  stopPlayback() {
    for (const src of this.sources) {
      try {
        src.stop();
      } catch {}
    }
    this.sources = [];
    if (this.context) this.nextPlayAt = this.context.currentTime;
  }

  stop(fromSocketClose = false) {
    this.closed = true;
    this.stopPlayback();
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
      this.context?.close();
    } catch {}
    this.processor = null;
    this.source = null;
    this.stream = null;
    this.context = null;
    if (!fromSocketClose && this.socket && this.socket.readyState < 2) {
      try {
        this.socket.close(1000, "User stopped voice session");
      } catch {}
    }
    this.socket = null;
  }
}
