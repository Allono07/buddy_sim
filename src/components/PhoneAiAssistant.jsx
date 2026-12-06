import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Volume2, CheckCircle2, XCircle } from "lucide-react";
import OpsMap from "./OpsMap";
import {
  sendSimGeminiChat,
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
      onTool: (name) => {
        if (name === "getVehicleStatus") setShowMap(true);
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

  const quickPrompts =
    role === "rider"
      ? [
          "What streets are assigned to me?",
          "Check pending requests",
          "Mark the open request as resolved",
        ]
      : [
          "Where is my rider?",
          "Report missed pickup on my street",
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
      </div>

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
            <p>{m.text}</p>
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
