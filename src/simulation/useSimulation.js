import { useEffect, useReducer, useRef } from "react";
import {
  initialState,
  reducer,
  delay,
  metrics,
  formatSpokenAlert,
} from "./engine";

export function useSimulation() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const audio = useRef(null);
  const chimeTimer = useRef(null);
  const distMeters = Math.round(metrics(state).distance);

  useEffect(() => {
    if (!state.moving) return;
    const id = setInterval(
      () => dispatch({ type: "tick" }),
      delay(state.speed),
    );
    return () => clearInterval(id);
  }, [state.moving, state.speed]);

  useEffect(() => {
    if (!state.notice) return;
    const player = new Audio("/assets/sounds/truck_alert.mp3");
    audio.current = player;
    player.play().catch(() => {});

    // Clip chime to ~1.1s then speak dynamic English announcement if enabled.
    chimeTimer.current = setTimeout(() => {
      try {
        player.pause();
        if (state.spokenAlerts && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const spokenText = state.broadcastNotice
            ? `${state.broadcastNotice.title}. ${state.broadcastNotice.body}`
            : state.routeIssueNotice ||
              formatSpokenAlert(
                distMeters,
                state.assignedVehicleNumber || "KA-01-1234",
                state.assignedZoneLabel,
              );
          const utterance = new SpeechSynthesisUtterance(spokenText);
          utterance.lang = "en-IN";
          window.speechSynthesis.speak(utterance);
        }
      } catch {
        /* Keep visual notification active when speech is unavailable. */
      }
    }, 1100);

    return () => {
      clearTimeout(chimeTimer.current);
      player.pause();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, [
    state.notice,
    state.notifications,
    state.spokenAlerts,
    state.assignedVehicleNumber,
    state.assignedZoneLabel,
  ]);

  useEffect(() => {
    if (!state.call) return;
    try {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(
          new SpeechSynthesisUtterance(
            formatSpokenAlert(
              distMeters,
              state.assignedVehicleNumber || "KA-01-1234",
              state.assignedZoneLabel,
            ),
          ),
        );
      }
    } catch {
      /* The visual call remains available when speech is unsupported. */
    }
    const id = setTimeout(() => dispatch({ type: "close", key: "call" }), 4500);
    return () => {
      clearTimeout(id);
      window.speechSynthesis?.cancel();
    };
  }, [state.call, state.calls]);

  return { state, dispatch, ...metrics(state) };
}
