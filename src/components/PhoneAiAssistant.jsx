import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Volume2, CheckCircle2, XCircle, Camera, Clock } from "lucide-react";
import OpsMap from "./OpsMap";
import FormattedAiText from "./FormattedAiText";
import {
  sendSimGeminiChat,
  triageSimPhoto,
  SimGeminiLiveClient,
} from "../simulation/geminiClient";

export default function PhoneAiAssistant({ sim, role = "resident" }) {
  const { state: s, dispatch: d } = sim;
  const stateRef = useRef(s);
  stateRef.current = s;

  const [input, setInput] = useState("");
  const [liveStatus, setLiveStatus] = useState("idle"); // idle | connecting | listening | speaking | error | stopped
  const [statusLabel, setStatusLabel] = useState(
    role === "rider"
      ? "Rider Gemini AI · Live Voice & Chat"
      : "Resident Gemini AI · Live Voice & Map",
  );
  const [sending, setSending] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [etaSummary, setEtaSummary] = useState(null);
  const [photoTriage, setPhotoTriage] = useState(null);
  const [triagingPhoto, setTriagingPhoto] = useState(false);
  const photoInputRef = useRef(null);
  const [messages, setMessages] = useState(() => [
    {
      speaker: "TrashBuddy",
      text:
        role === "rider"
          ? "Hi! I’m TrashBuddy (Gemini Live), your Bengaluru rider assistant. Tap the mic to speak or type below."
          : "Hi! I’m TrashBuddy (Gemini Live), your Bengaluru BBMP vehicle assistant. Tap the mic to speak or ask where your rider is.",
    },
  ]);
  const liveRef = useRef(null);

  useEffect(() => {
    liveRef.current?.stop();
    liveRef.current = null;
    setLiveStatus("idle");
    setStatusLabel(
      role === "rider"
        ? "Rider Gemini AI · Live Voice & Chat"
        : "Resident Gemini AI · Live Voice & Map",
    );
    setMessages([
      {
        speaker: "TrashBuddy",
        text:
          role === "rider"
            ? "Hi! I’m TrashBuddy (Gemini Live), your Bengaluru rider assistant. Tap the mic to speak or type below."
            : "Hi! I’m TrashBuddy (Gemini Live), your Bengaluru BBMP vehicle assistant. Tap the mic to speak or ask where your rider is.",
      },
    ]);
    setShowMap(false);
    setEtaSummary(null);
    setPhotoTriage(null);
  }, [role]);

  useEffect(() => {
    return () => {
      liveRef.current?.stop();
    };
  }, []);

  async function toggleGeminiLive() {
    if (liveStatus === "connecting" || liveStatus === "listening" || liveStatus === "speaking") {
      liveRef.current?.stop();
      liveRef.current = null;
      setLiveStatus("stopped");
      setStatusLabel("Gemini Live stopped");
      return;
    }

    const client = new SimGeminiLiveClient({
      role,
      getState: () => stateRef.current,
      dispatch: d,
      onStatus: (stateName, detail) => {
        setLiveStatus(stateName);
        setStatusLabel(detail);
      },
      onTranscript: (speaker, text) => {
        if (!text?.trim()) return;
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.speaker === speaker && last.streaming) {
            return [
              ...prev.slice(0, -1),
              { ...last, text: `${last.text} ${text}`.trim() },
            ];
          }
          return [...prev.slice(-6), { speaker, text, streaming: true }];
        });
      },
      onTool: (name, result) => {
        if (name === "getVehicleStatus") setShowMap(true);
        if (name === "getPredictedArrival" && result?.summary) {
          setEtaSummary(result);
        }
      },
    });
    liveRef.current = client;
    try {
      await client.start();
    } catch (err) {
      setLiveStatus("error");
      setStatusLabel(err.message);
      setMessages((prev) => [
        ...prev.slice(-6),
        { speaker: "System", text: err.message },
      ]);
    }
  }

  async function submitPrompt(rawPrompt) {
    const prompt = String(rawPrompt || "").trim();
    if (!prompt || sending) return;
    setSending(true);
    setInput("");
    setMessages((prev) => [...prev.slice(-6), { speaker: "You", text: prompt }]);
    try {
      const data = await sendSimGeminiChat({
        role,
        prompt,
        simState: stateRef.current,
      });
      for (const m of data.mutations || []) {
        d(m);
      }
      const calledMap = (data.toolCalls || []).some(
        (c) => c.name === "getVehicleStatus",
      );
      if (calledMap) setShowMap(true);
      const etaCall = (data.toolCalls || []).find(
        (c) => c.name === "getPredictedArrival" && c.result?.summary,
      );
      if (etaCall) setEtaSummary(etaCall.result);
      const toolsUsed = (data.toolCalls || []).map((c) => c.name).join(", ");
      setMessages((prev) => [
        ...prev.slice(-6),
        { speaker: "TrashBuddy", text: data.answer, tool: toolsUsed || undefined },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev.slice(-6),
        {
          speaker: "System",
          text: `${err.message} (Check Backend URL in Settings if running locally.)`,
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function handlePhotoUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || triagingPhoto) return;
    setTriagingPhoto(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Could not read photo."));
        reader.readAsDataURL(file);
      });
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Unsupported image."));
        image.src = String(dataUrl);
      });
      const scale = Math.min(1, 960 / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      const jpegUrl = canvas.toDataURL("image/jpeg", 0.8);
      const res = await triageSimPhoto({
        imageBase64: jpegUrl.split(",")[1] || "",
        mimeType: "image/jpeg",
        simState: stateRef.current,
      });
      setPhotoTriage({
        previewUrl: jpegUrl,
        triage: res.triage,
        duplicates: res.duplicates || [],
      });
      if (res.confirmationAction) {
        d({
          type: "prepare_voice_action",
          action: {
            ...res.confirmationAction,
            payload: {
              ...res.confirmationAction.payload,
              photoDataUrl: jpegUrl,
            },
          },
        });
      }
      setMessages((prev) => [
        ...prev.slice(-6),
        {
          speaker: "TrashBuddy",
          tool: "triagePhoto",
          text: `Analyzed photo (${res.triage?.severity || "medium"} severity): ${res.triage?.summary || "Issue ready to confirm."}`,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev.slice(-6),
        { speaker: "System", text: err.message || "Photo triage failed." },
      ]);
    } finally {
      setTriagingPhoto(false);
    }
  }

  const quickPrompts =
    role === "rider"
      ? [
          "Which requests are nearest?",
          "Skip Church Street due to roadblock",
          "What streets are assigned to me?",
        ]
      : [
          "Where is my rider & arrival ETA?",
          "Report overflowing bin on my street",
          "Show my reports",
        ];

  const isLive =
    liveStatus === "connecting" ||
    liveStatus === "listening" ||
    liveStatus === "speaking";

  return (
    <div className="ai-phone-wrap">
      <div className="ai-status-pill">
        <span>{statusLabel}</span>
        {liveStatus === "speaking" && <Volume2 size={14} />}
      </div>

      <div className="ai-chips">
        {quickPrompts.map((label) => (
          <button
            key={label}
            type="button"
            className="ai-chip"
            disabled={sending}
            onClick={() => submitPrompt(label)}
          >
            {label}
          </button>
        ))}
        {role === "resident" && (
          <>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={handlePhotoUpload}
            />
            <button
              type="button"
              className="ai-chip"
              disabled={triagingPhoto}
              onClick={() => photoInputRef.current?.click()}
            >
              <Camera size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
              {triagingPhoto ? "Analyzing…" : "Snap/Upload Photo"}
            </button>
          </>
        )}
      </div>

      {etaSummary && (
        <div className="ai-confirm-card" role="status">
          <strong>
            <Clock size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
            Predicted Arrival ({etaSummary.historicalWindow?.label || "ETA"})
          </strong>
          <p>{etaSummary.summary}</p>
        </div>
      )}

      {photoTriage && (
        <div className="sim-photo-preview">
          <div className="phone-list-top">
            <strong>Gemini Vision Triage</strong>
            <span className="sim-chip warn">
              Severity: {photoTriage.triage?.severity || "medium"}
            </span>
          </div>
          <img src={photoTriage.previewUrl} alt="Triaged issue preview" />
          {photoTriage.duplicates.length > 0 && (
            <small className="sim-dup-warn">
              Duplicate found {photoTriage.duplicates[0].distanceMeters} m away ({photoTriage.duplicates[0].id}) — will link on submit.
            </small>
          )}
        </div>
      )}

      {showMap && (
        <div className="ai-inline-map">
          <OpsMap sim={sim} compact />
        </div>
      )}

      {s.pendingVoiceAction && (
        <div className="ai-confirm-card" role="region" aria-label="Confirm action">
          <strong>Confirm before saving</strong>
          <p>{s.pendingVoiceAction.summary}</p>
          <div className="ai-confirm-actions">
            <button
              type="button"
              className="button"
              onClick={() => d({ type: "cancel_voice_action" })}
            >
              <XCircle size={13} /> Cancel
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => d({ type: "confirm_voice_action" })}
            >
              <CheckCircle2 size={13} /> Confirm
            </button>
          </div>
        </div>
      )}

      <div className="ai-chat-log" aria-live="polite">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`ai-bubble ${m.speaker === "You" ? "user" : "assistant"}`}
          >
            <small>
              {m.speaker}
              {m.tool ? ` · ${m.tool}` : ""}
            </small>
            {m.speaker === "You" ? <p>{m.text}</p> : <FormattedAiText text={m.text} />}
          </div>
        ))}
      </div>

      <form
        className="ai-input-row"
        onSubmit={(e) => {
          e.preventDefault();
          submitPrompt(input);
        }}
      >
        <button
          type="button"
          className={`icon-button ${isLive ? "primary" : ""}`}
          aria-label={isLive ? "Stop Gemini Live voice" : "Start Gemini Live voice"}
          title={isLive ? "Stop Gemini Live voice" : "Start Gemini Live voice"}
          onClick={toggleGeminiLive}
        >
          {isLive ? <MicOff size={15} /> : <Mic size={15} />}
        </button>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          placeholder={sending ? "Asking Gemini…" : "Ask Gemini TrashBuddy…"}
          aria-label="Ask TrashBuddy"
        />
        <button
          type="submit"
          disabled={sending}
          className="icon-button primary"
          aria-label="Send message"
        >
          <Send size={14} />
        </button>
      </form>
    </div>
  );
}
