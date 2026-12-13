import { useEffect, useRef, useState } from "react";
import { Sparkles, CheckCircle2, Mic, MicOff, Send, Bell } from "lucide-react";
import { Card } from "./DashboardPanels";
import FormattedAiText from "./FormattedAiText";
import {
  getSimBackendUrl,
  sendSimGeminiChat,
  SimGeminiLiveClient,
} from "../simulation/geminiClient";

const ADMIN_PRESETS = [
  "How many residents and riders are there?",
  "How many open or resolved service requests?",
  "Show zone coverage and assignment status",
];

export default function AdminAiPanel({ sim }) {
  const { state: s, dispatch: d } = sim;
  const stateRef = useRef(s);
  stateRef.current = s;

  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [liveStatus, setLiveStatus] = useState("idle");
  const [liveTranscript, setLiveTranscript] = useState("");
  const liveRef = useRef(null);

  useEffect(() => {
    return () => liveRef.current?.stop();
  }, []);

  async function ask(question) {
    const q = String(question || prompt).trim();
    if (!q || loading) return;
    setError("");
    setLoading(true);
    try {
      const data = await sendSimGeminiChat({
        role: "admin",
        prompt: q,
        simState: stateRef.current,
      });
      setResult(data);
      setPrompt("");
    } catch (err) {
      setError(`${err.message} (Backend: ${getSimBackendUrl()})`);
    } finally {
      setLoading(false);
    }
  }

  async function toggleAdminLiveVoice() {
    if (liveStatus === "connecting" || liveStatus === "listening" || liveStatus === "speaking") {
      liveRef.current?.stop();
      liveRef.current = null;
      setLiveStatus("stopped");
      return;
    }
    setError("");
    setLiveTranscript("");
    const client = new SimGeminiLiveClient({
      role: "admin",
      getState: () => stateRef.current,
      dispatch: d,
      onStatus: (stateName) => setLiveStatus(stateName),
      onTranscript: (who, text) => {
        if (!text?.trim()) return;
        setLiveTranscript((prev) => `${prev ? `${prev}\n` : ""}${who}: ${text}`);
      },
      onTool: (_name, toolResult) => {
        setResult({
          answer: liveTranscript || "Live voice tool executed via Gemini.",
          toolCalls: [{ name: "getAdminAnalytics", ok: true, result: toolResult }],
        });
      },
    });
    liveRef.current = client;
    try {
      await client.start();
    } catch (err) {
      setLiveStatus("error");
      setError(`${err.message} (Backend: ${getSimBackendUrl()})`);
    }
  }

  const isLive =
    liveStatus === "connecting" ||
    liveStatus === "listening" ||
    liveStatus === "speaking";

  return (
    <div className="admin-ai-stack">
      <Card
        title="Admin Gemini Analytics Copilot"
        sub={`Connected to ${getSimBackendUrl()} · real Gemini AI & Live Voice`}
      >
        <div className="ai-chips">
          {ADMIN_PRESETS.map((q) => (
            <button
              key={q}
              type="button"
              className="ai-chip"
              disabled={loading}
              onClick={() => ask(q)}
            >
              {q}
            </button>
          ))}
        </div>
        <form
          className="ai-input-row"
          style={{ marginTop: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            ask(prompt);
          }}
        >
          <button
            type="button"
            className={`icon-button ${isLive ? "primary" : ""}`}
            aria-label={isLive ? "Stop Gemini Live voice" : "Ask admin analytics via Gemini Live"}
            onClick={toggleAdminLiveVoice}
          >
            {isLive ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask Gemini e.g. How many residents, riders, or open requests?"
            aria-label="Admin analytics prompt"
          />
          <button type="submit" className="button primary" disabled={loading}>
            <Send size={14} /> {loading ? "Asking…" : "Ask Gemini"}
          </button>
        </form>
        {isLive && (
          <p className="muted" style={{ marginTop: 8 }}>
            Gemini Live: {liveStatus} — speak your analytics question.
          </p>
        )}
        {error && <p className="muted" style={{ marginTop: 8, color: "#b91c1c" }}>{error}</p>}
        {liveTranscript && (
          <pre style={{ marginTop: 10, whiteSpace: "pre-wrap", fontSize: 11 }}>
            {liveTranscript}
          </pre>
        )}
        {result && (
          <div className="admin-ai-answer">
            <div className="flex items-center gap-2">
              <Sparkles size={15} />
              <strong>Gemini response</strong>
            </div>
            <FormattedAiText text={result.answer} />
            {result.toolCalls?.length > 0 && (
              <details>
                <summary>Tool result ({result.toolCalls[0].name})</summary>
                <pre>{JSON.stringify(result.toolCalls[0].result, null, 2)}</pre>
              </details>
            )}
          </div>
        )}
      </Card>

      <Card
        title="Service Requests Desk"
        sub="Live requests & dummy broadcasts to Resident phone"
        actions={
          <button
            type="button"
            className="ai-chip"
            onClick={() =>
              d({
                type: "send_dummy_broadcast",
                title: "Public Holiday Collection Delay",
                body: "Simulated admin push: No pickup today due to holiday; collection resumes tomorrow 8:15 AM.",
              })
            }
          >
            <Bell size={12} style={{ display: "inline", marginRight: 4 }} />
            Send Dummy Broadcast
          </button>
        }
      >
        <div className="phone-list">
          {s.serviceRequests.map((req) => (
            <div className="phone-list-item column" key={req.id}>
              <div className="phone-list-top">
                <strong>{req.id} · {req.street}</strong>
                <span className={`sim-chip ${req.status}`}>
                  {req.status.replace("_", " ")}
                </span>
              </div>
              <p>{req.description}</p>
              <small>Rider: {req.assignedRiderId || "Unassigned"}</small>
              {req.status !== "resolved" && (
                <div className="ai-confirm-actions">
                  <button
                    type="button"
                    className="button"
                    onClick={() =>
                      d({
                        type: "update_request_status",
                        requestId: req.id,
                        status: "in_progress",
                      })
                    }
                  >
                    In progress
                  </button>
                  <button
                    type="button"
                    className="button primary"
                    onClick={() =>
                      d({
                        type: "update_request_status",
                        requestId: req.id,
                        status: "resolved",
                      })
                    }
                  >
                    <CheckCircle2 size={13} /> Resolve
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
