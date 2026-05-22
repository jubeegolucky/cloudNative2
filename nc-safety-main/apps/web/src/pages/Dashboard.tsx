import { useEffect, useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { api, API_BASE, type StatsResponse, type EventRow } from "../api";

export default function Dashboard() {
  const { t } = useTranslation();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [live, setLive] = useState(false);
  const sseRef = useRef<EventSource | null>(null);

  useEffect(() => {
    api.openEvents().then((evs) => {
      setEvents(evs);
      if (evs[0]) setSel(evs[0].id);
    });
  }, []);

  const refresh = async () => {
    if (!sel) return;
    try {
      setStats(await api.stats(sel));
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    if (!sel) return;
    refresh();

    // Prefer real SSE; fall back to polling if the connection can't be established.
    const token = localStorage.getItem("token") ?? "";
    const es = new EventSource(`${API_BASE}/streams/stats?token=${encodeURIComponent(token)}`);
    sseRef.current = es;
    let pollId: number | null = null;

    es.addEventListener("open", () => setLive(true));
    es.addEventListener("stats", (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data) as { eventId: string };
        if (payload.eventId === sel) refresh();
      } catch {
        refresh();
      }
    });
    es.addEventListener("error", () => {
      setLive(false);
      es.close();
      if (pollId == null) pollId = window.setInterval(refresh, 3000);
    });

    return () => {
      es.close();
      setLive(false);
      if (pollId != null) clearInterval(pollId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  if (events.length === 0) {
    return (
      <div className="card">
        <h2>{t("dashboard")}</h2>
        <p>{t("noOpenEvents")}</p>
      </div>
    );
  }

  if (!stats) return <div className="card">Loading…</div>;

  return (
    <div>
      <div className="card">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <strong>{t("selectEvent")}:</strong>
          <select
            value={sel ?? ""}
            onChange={(e) => setSel(e.target.value)}
            style={{ borderRadius: 9999, padding: "8px 14px" }}
          >
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title} ({ev.severity})
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="card">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>
            {stats.event.title}{" "}
            <small style={{ color: "#64748b", fontSize: 14 }}>({stats.event.severity})</small>
          </h2>
          <span className={`live-badge ${live ? "on" : "off"}`}>
            ● {t("live")} · {live ? t("liveConnected") : t("liveDisconnected")}
          </span>
        </div>
        <div className="stats-grid" style={{ marginTop: 16 }}>
          <div className="stat">
            <div className="v">{stats.total}</div>
            <div className="l">{t("total")}</div>
          </div>
          <div className="stat safe">
            <div className="v">{stats.safe}</div>
            <div className="l">{t("safe")}</div>
          </div>
          <div className="stat help">
            <div className="v">{stats.needHelp}</div>
            <div className="l">{t("needHelp")}</div>
          </div>
          <div className="stat injured">
            <div className="v">{stats.injured}</div>
            <div className="l">{t("injured")}</div>
          </div>
          <div className="stat unreported">
            <div className="v">{stats.unreported}</div>
            <div className="l">{t("unreported")}</div>
          </div>
        </div>
        <div className="progress">
          <div style={{ width: `${stats.percentReported}%` }} />
        </div>
        <div style={{ fontSize: 13, color: "#64748b" }}>
          {t("reportedPercent")}: {stats.percentReported}%
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <table>
          <thead>
            <tr>
              <th>{t("name")}</th>
              <th>{t("status")}</th>
              <th>{t("message")}</th>
              <th>{t("contact")}</th>
            </tr>
          </thead>
          <tbody>
            {stats.rows.map((r) => {
              const statusClassMap: Record<string, string> = {
                SAFE: "safe",
                NEED_HELP: "help",
                INJURED: "injured",
              };
              const cls = statusClassMap[r.status] ?? "unreported";
              return (
                <tr key={r.empId} className={r.status === "UNREPORTED" ? "unreported" : ""}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{r.name}</div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>{r.email}</div>
                  </td>
                  <td>
                    <span className={`badge ${cls}`}>
                      {r.status === "UNREPORTED" ? t("unreported") : t(cls as any)}
                    </span>
                  </td>
                  <td style={{ fontSize: 12, color: "#475569" }}>
                    {r.location && <div>📍 {r.location}</div>}
                    {r.message && <div>💬 {r.message}</div>}
                  </td>
                  <td>
                    {r.phone && (
                      <div className="contact-btns">
                        <a href={`tel:${r.phone}`}>{t("call")}</a>
                        <a className="sms" href={`sms:${r.phone}`}>
                          {t("sms")}
                        </a>
                        <a className="line" href={`https://line.me/R/ti/p/~${r.phone}`}>
                          {t("line")}
                        </a>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
