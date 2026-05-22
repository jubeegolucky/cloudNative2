import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type DisasterNewsItem, type EventRow } from "../api";
import { useAuth } from "../auth";
import { eventPresetsForWorkArea } from "../workAreaEventPresets";
import EmployeeManagement from "./EmployeeManagement";

export type AdminView = "create" | "events" | "employees";

export default function Admin({ view }: { view: AdminView }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [type, setType] = useState("EARTHQUAKE");
  const [severity, setSeverity] = useState("MEDIUM");
  const [title, setTitle] = useState("");
  const [presetId, setPresetId] = useState<string>("");
  const [news, setNews] = useState<DisasterNewsItem[]>([]);
  const [newsRegion, setNewsRegion] = useState<{
    countryCode: string;
    workAreaCode: string | null;
    workAreaName: string | null;
  } | null>(null);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsError, setNewsError] = useState("");
  const [showAllNews, setShowAllNews] = useState(false);

  const presets = useMemo(() => eventPresetsForWorkArea(user?.workAreaCode), [user?.workAreaCode]);

  // 提醒功能狀態
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderToast, setReminderToast] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );

  // 事件建立忙碌狀態控制
  const [createBusy, setCreateBusy] = useState(false);

  // 維運管理篩選與排序 State
  const [statusFilter, setStatusFilter] = useState<"OPEN" | "CLOSED" | "ALL">("OPEN");
  const [timeFilter, setTimeFilter] = useState<"3DAYS" | "7DAYS" | "30DAYS" | "ALL">("7DAYS");
  // 擴充排序類型的 State 型別
  const [sortBy, setSortBy] = useState<
    "NEWEST" | "OLDEST" | "SEVERITY_HIGH" | "SEVERITY_LOW" | "TYPE"
  >("NEWEST");
  const [showAllEvents, setShowAllEvents] = useState(false);

  async function triggerReminder() {
    if (reminderBusy) return;
    setReminderBusy(true);
    setReminderToast(null);
    try {
      await api.adminTriggerReminders();
      setReminderToast({ kind: "ok", text: t("adminTriggerReminderSent") });
    } catch (err) {
      setReminderToast({
        kind: "err",
        text: `${t("adminTriggerReminderFailed")}: ${(err as Error).message}`,
      });
    } finally {
      setReminderBusy(false);
      setTimeout(() => setReminderToast(null), 5000);
    }
  }

  useEffect(() => {
    const list = eventPresetsForWorkArea(user?.workAreaCode);
    const first = list[0];
    if (!first) return;
    setPresetId(first.id);
    setType(first.type);
    setTitle(i18n.t(first.titleKey));
  }, [user?.workAreaCode]);

  useEffect(() => {
    if (!presetId) return;
    const row = presets.find((p) => p.id === presetId);
    if (row) {
      setType(row.type);
      setTitle(i18n.t(row.titleKey));
    }
  }, [i18n.language, presetId, presets, i18n]);

  const load = () => api.adminEvents().then(setEvents);
  const loadNews = async () => {
    setNewsLoading(true);
    setNewsError("");
    try {
      const payload = await api.adminDisasterNews();
      setNews(payload.items);
      setNewsRegion(payload.region ?? null);
      setShowAllNews(false);
    } catch {
      setNewsError(t("adminNewsLoadFailed"));
    } finally {
      setNewsLoading(false);
    }
  };

  useEffect(() => {
    load();
    loadNews();
  }, []);

  const onPresetChange = (id: string) => {
    setPresetId(id);
    const row = presets.find((p) => p.id === id);
    if (row) {
      setType(row.type);
      setTitle(i18n.t(row.titleKey));
    }
  };

  const getLocalISOString = () => {
    const now = new Date();
    const tzoffset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - tzoffset).toISOString().slice(0, 16);
  };

  const [eventDate, setEventDate] = useState<string>(getLocalISOString());

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || createBusy) return;

    setCreateBusy(true);

    try {
      await api.createEvent({
        type,
        severity,
        title,
        startedAt: new Date(eventDate).toISOString(),
      } as any);

      window.alert("事件建立成功！");

      setTitle("");
      setEventDate(getLocalISOString());

      const row = presets.find((p) => p.id === presetId) ?? presets[0];
      if (row) setTitle(i18n.t(row.titleKey));

      await load();
    } catch (err) {
      window.alert(`建立失敗: ${(err as Error).message}`);
    } finally {
      setCreateBusy(false);
    }
  };

  const toggleEvent = async (ev: EventRow) => {
    const actionText = ev.closed ? "重新開啟" : "結案關閉";

    // 系統原生雙重確認彈窗
    if (!window.confirm(`確定要${actionText}此事件嗎？`)) {
      return;
    }

    try {
      if (ev.closed) {
        await api.reopenEvent(ev.id);
      } else {
        await api.closeEvent(ev.id);
      }
      window.alert(`事件已成功${actionText}！`);
      load();
    } catch (err) {
      window.alert(`操作失敗: ${(err as Error).message}`);
    }
  };

  const visibleNews = showAllNews ? news : news.slice(0, 5);

  // 時間篩選過濾
  const timeFilteredEvents = useMemo(() => {
    let result = [...events];
    const nowTime = new Date().getTime();
    if (timeFilter === "3DAYS") {
      const boundary = nowTime - 3 * 24 * 60 * 60 * 1000;
      result = result.filter((ev) => new Date(ev.startedAt).getTime() >= boundary);
    } else if (timeFilter === "7DAYS") {
      const boundary = nowTime - 7 * 24 * 60 * 60 * 1000;
      result = result.filter((ev) => new Date(ev.startedAt).getTime() >= boundary);
    } else if (timeFilter === "30DAYS") {
      const boundary = nowTime - 30 * 24 * 60 * 60 * 1000;
      result = result.filter((ev) => new Date(ev.startedAt).getTime() >= boundary);
    }
    return result;
  }, [events, timeFilter]);

  // 動態統計數量
  const tabCounts = useMemo(() => {
    return {
      OPEN: timeFilteredEvents.filter((ev) => !ev.closed).length,
      CLOSED: timeFilteredEvents.filter((ev) => ev.closed).length,
      ALL: timeFilteredEvents.length,
    };
  }, [timeFilteredEvents]);

  const filteredAndSortedEvents = useMemo(() => {
    let result = [...timeFilteredEvents];

    if (statusFilter === "OPEN") {
      result = result.filter((ev) => !ev.closed);
    } else if (statusFilter === "CLOSED") {
      result = result.filter((ev) => ev.closed);
    }

    // 依據選擇的排序種類進行矩陣排列
    if (sortBy === "NEWEST") {
      result.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    } else if (sortBy === "OLDEST") {
      result.sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
    } else if (sortBy === "SEVERITY_HIGH") {
      const weights: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
      result.sort((a, b) => (weights[b.severity] || 0) - (weights[a.severity] || 0));
    } else if (sortBy === "SEVERITY_LOW") {
      const weights: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
      result.sort((a, b) => (weights[a.severity] || 0) - (weights[b.severity] || 0)); // 低到高排序
    } else if (sortBy === "TYPE") {
      result.sort((a, b) => a.type.localeCompare(b.type)); // 依照類型字母排序
    }

    return result;
  }, [timeFilteredEvents, statusFilter, sortBy]);

  // 控制分頁顯示數量
  const visibleEvents = showAllEvents
    ? filteredAndSortedEvents
    : filteredAndSortedEvents.slice(0, 10);

  // 取得 Severity 的精緻 Badge 樣式
  const getSeverityBadgeStyle = (sev: string) => {
    const base = {
      padding: "4px 8px",
      borderRadius: "12px",
      fontSize: "12px",
      fontWeight: 600,
      display: "inline-block",
    };
    if (sev === "CRITICAL")
      return { ...base, backgroundColor: "#fef2f2", color: "#991b1b", border: "1px solid #fca5a5" };
    if (sev === "HIGH")
      return { ...base, backgroundColor: "#fff7ed", color: "#c2410c", border: "1px solid #fed7aa" };
    if (sev === "MEDIUM")
      return { ...base, backgroundColor: "#fefce8", color: "#854d0e", border: "1px solid #fef08a" };
    return { ...base, backgroundColor: "#f0f9ff", color: "#0369a1", border: "1px solid #bae6fd" };
  };

  return (
    <div>
      {view === "create" && (
        <>
      <div className="card">
        <h2>{t("createEvent")}</h2>
        <form className="event-form" onSubmit={create}>
          <div
            className="full"
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 10,
              alignItems: "end",
            }}
          >
            <div>
              <label style={{ display: "block", fontSize: 13, color: "#475569", marginBottom: 4 }}>
                {t("adminDisasterPreset")}
              </label>
              <select
                value={presetId}
                onChange={(e) => onPresetChange(e.target.value)}
                aria-label={t("adminDisasterPreset")}
              >
                {presets.map((row) => (
                  <option key={row.id} value={row.id}>
                    {t(row.titleKey)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: 13, color: "#475569", marginBottom: 4 }}>
                {t("severity")}
              </label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                aria-label={t("severity")}
              >
                {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </div>
          </div>
          <p className="full" style={{ margin: "4px 0 0", fontSize: 12, color: "#64748b" }}>
            {t("adminTitleEditableHint")}
          </p>
          <input
            className="full"
            placeholder={t("title")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={createBusy}
          />

          {/* 自訂事件日期與時間選擇器 */}
          <div className="full" style={{ marginBottom: "6px" }}>
            <label style={{ display: "block", fontSize: 13, color: "#475569", marginBottom: 4 }}>
              事件日期與時間
            </label>
            <input
              type="datetime-local"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              disabled={createBusy}
              style={{
                width: "100%",
                padding: "8px 12px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                fontSize: "14px",
                boxSizing: "border-box",
              }}
              required
            />
          </div>

          <div className="full" style={{ marginTop: "4px" }}>
            <button
              type="submit"
              className="btn-primary full"
              disabled={createBusy}
              style={{
                background: createBusy ? "#94a3b8" : undefined,
                cursor: createBusy ? "not-allowed" : "pointer",
              }}
            >
              {createBusy ? "建立中..." : t("createEvent")}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ marginBottom: 8 }}>{t("adminLiveInfo")}</h2>
          <button
            onClick={loadNews}
            style={{ border: 0, background: "transparent", color: "#2563eb" }}
          >
            {t("refresh")}
          </button>
        </div>
        <p style={{ marginTop: 0, color: "#64748b", fontSize: 14 }}>{t("adminLiveInfoHint")}</p>
        {newsRegion && (
          <p style={{ marginTop: 6, color: "#475569", fontSize: 13 }}>
            {t("adminLiveInfoRegion", {
              name: newsRegion.workAreaName ?? newsRegion.countryCode.toUpperCase(),
            })}
          </p>
        )}
        {newsLoading && <p>{t("loading")}</p>}
        {!!newsError && <p className="err">{newsError}</p>}
        {!newsLoading && !newsError && news.length === 0 && <p>{t("noNews")}</p>}
        {(() => {
          const now = new Date();
          const groups: { [key: string]: typeof visibleNews } = {
            today: [],
            yesterday: [],
            older: [],
          };

          const processedNews = visibleNews.map((item) => {
            const newsDate = new Date(item.publishedAt);
            const diffInMinutes = Math.floor((now.getTime() - newsDate.getTime()) / (1000 * 60));

            const isToday =
              newsDate.getFullYear() === now.getFullYear() &&
              newsDate.getMonth() === now.getMonth() &&
              newsDate.getDate() === now.getDate();

            const yesterdayDate = new Date(now);
            yesterdayDate.setDate(now.getDate() - 1);
            const isYesterday =
              newsDate.getFullYear() === yesterdayDate.getFullYear() &&
              newsDate.getMonth() === yesterdayDate.getMonth() &&
              newsDate.getDate() === yesterdayDate.getDate();

            let groupKey = "older";
            if (isToday) groupKey = "today";
            else if (isYesterday) groupKey = "yesterday";

            let relativeTime = "";
            let isBreaking = false;

            if (diffInMinutes >= 0 && diffInMinutes < 60) {
              relativeTime = `[${diffInMinutes} 分鐘前] `;
              isBreaking = true;
            } else if (diffInMinutes < 1440) {
              relativeTime = `[${Math.floor(diffInMinutes / 60)} 小時前] `;
            } else {
              relativeTime = `[${Math.floor(diffInMinutes / 1440)} 天前] `;
            }

            const timeOptions: Intl.DateTimeFormatOptions = {
              hour: "numeric",
              minute: "2-digit",
              hour12: true,
            };
            const displayOriginalTime = `${newsDate.getFullYear()}/${newsDate.getMonth() + 1}/${newsDate.getDate()} ${newsDate.toLocaleTimeString("zh-TW", timeOptions)}`;

            return {
              ...item,
              groupKey,
              relativeTime,
              isBreaking,
              displayOriginalTime,
            };
          });

          processedNews.forEach((item) => {
            groups[item.groupKey].push(item);
          });

          const groupTitles: { [key: string]: string } = {
            today: "今天",
            yesterday: "昨天",
            older: "更早以前",
          };

          return (
            <div>
              {["today", "yesterday", "older"].map((key) => {
                const groupItems = groups[key];
                if (groupItems.length === 0) return null;

                return (
                  <div key={key} style={{ marginTop: "24px" }}>
                    <div style={{ display: "flex", alignItems: "center", margin: "36px 0 20px 0" }}>
                      <div style={{ flex: 1, height: "1px", backgroundColor: "#e2e8f0" }}></div>
                      <span
                        style={{
                          fontSize: "13px",
                          fontWeight: 600,
                          color: "#64748b",
                          margin: "0 16px",
                          letterSpacing: "0.05em",
                        }}
                      >
                        {groupTitles[key]}
                      </span>
                      <div style={{ flex: 1, height: "1px", backgroundColor: "#e2e8f0" }}></div>
                    </div>

                    {groupItems.map((item: any) => (
                      <a
                        key={`${item.source}-${item.link}`}
                        href={item.link}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          display: "block",
                          padding: "14px 8px",
                          borderBottom: "1px solid #f1f5f9",
                          textDecoration: "none",
                          transition: "background-color 0.2s",
                        }}
                      >
                        <div style={{ fontSize: "15px", color: "#1a2332", lineHeight: "1.4" }}>
                          {item.isBreaking && (
                            <span
                              style={{
                                backgroundColor: "#fee2e2",
                                color: "#dc2626",
                                fontWeight: 800,
                                fontSize: "11px",
                                padding: "2px 6px",
                                borderRadius: "4px",
                                border: "1px solid #fca5a5",
                                marginRight: "6px",
                                display: "inline-block",
                                verticalAlign: "middle",
                              }}
                            >
                              突發最新
                            </span>
                          )}
                          <span
                            style={{
                              fontWeight: 700,
                              color: item.isBreaking ? "#dc2626" : "#2563eb",
                              marginRight: "4px",
                            }}
                          >
                            {item.relativeTime}
                          </span>
                          <span style={{ fontWeight: 600 }}>{item.title}</span>
                        </div>

                        <div
                          style={{
                            fontSize: "12px",
                            color: "#64748b",
                            marginTop: 6,
                            display: "flex",
                            gap: "8px",
                          }}
                        >
                          <span style={{ fontWeight: 500, color: "#475569" }}>{item.source}</span>
                          <span>·</span>
                          <span>發布於：{item.displayOriginalTime}</span>
                        </div>

                        {item.summary && (
                          <div
                            style={{
                              marginTop: 8,
                              color: "#475569",
                              fontSize: "13px",
                              lineHeight: "1.5",
                            }}
                          >
                            {item.summary.slice(0, 120)}
                            {item.summary.length > 120 ? "..." : ""}
                          </div>
                        )}
                      </a>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })()}

        {!newsLoading && !newsError && news.length > 5 && (
          <button
            onClick={() => setShowAllNews((v) => !v)}
            style={{
              marginTop: 12,
              border: 0,
              background: "transparent",
              color: "#2563eb",
              padding: 0,
            }}
          >
            {showAllNews ? t("showLess") : t("showMore")}
          </button>
        )}
      </div>
        </>
      )}

      {view === "events" && (
      <div className="card">
        <h2>{t("adminEventManagement")}</h2>

        {/* 發送提醒區塊 */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            margin: "4px 0 20px",
          }}
        >
          <button
            type="button"
            onClick={triggerReminder}
            disabled={reminderBusy}
            style={{
              background: reminderBusy ? "#94a3b8" : "#16a34a",
              color: "white",
              border: 0,
              padding: "8px 14px",
              borderRadius: 6,
              cursor: reminderBusy ? "not-allowed" : "pointer",
              fontWeight: 600,
            }}
          >
            {t("adminTriggerReminder")}
          </button>
          <span style={{ fontSize: 12, color: "#64748b" }}>{t("adminTriggerReminderHint")}</span>
          {reminderToast && (
            <span
              style={{
                fontSize: 13,
                color: reminderToast.kind === "ok" ? "#15803d" : "#b91c1c",
                fontWeight: 500,
              }}
            >
              {reminderToast.text}
            </span>
          )}
        </div>

        {/* 高級維運篩選控制面板工具列 */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 16,
            flexWrap: "wrap",
            borderBottom: "1px solid #e2e8f0",
            paddingBottom: "0px",
            marginBottom: "16px",
          }}
        >
          {/* 文字底線流 (Underline Tabs) 風格 */}
          <div style={{ display: "flex", gap: "24px", margin: 0, padding: 0 }}>
            {[
              { key: "OPEN", label: "開啟中", count: tabCounts.OPEN },
              { key: "CLOSED", label: "已關閉", count: tabCounts.CLOSED },
              { key: "ALL", label: "全部", count: tabCounts.ALL },
            ].map((tab) => {
              const isActive = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.key as any);
                    setShowAllEvents(false);
                  }}
                  style={{
                    background: "transparent",
                    color: isActive ? "#2563eb" : "#64748b",
                    border: "none",
                    borderBottom: isActive ? "2px solid #2563eb" : "2px solid transparent",
                    padding: "12px 4px",
                    fontSize: "14px",
                    fontWeight: isActive ? 600 : 500,
                    cursor: "pointer",
                    marginBottom: "-1px",
                    transition: "all 0.15s",
                    display: "flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <span>{tab.label}</span>
                  <span
                    style={{
                      fontSize: "12px",
                      color: isActive ? "#2563eb" : "#94a3b8",
                      fontWeight: 400,
                    }}
                  >
                    ({tab.count})
                  </span>
                </button>
              );
            })}
          </div>

          {/* 右側：時間範圍篩選 + 排序選單 */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "16px",
              flexWrap: "wrap",
              paddingBottom: "10px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ fontSize: "13px", color: "#64748b", fontWeight: 500 }}>時間範圍:</span>
              <select
                value={timeFilter}
                onChange={(e) => {
                  setTimeFilter(e.target.value as any);
                  setShowAllEvents(false);
                }}
                style={{
                  padding: "6px 10px",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  fontSize: "13px",
                  color: "#1e293b",
                  background: "white",
                }}
              >
                <option value="3DAYS">近 3 天</option>
                <option value="7DAYS">近 7 天</option>
                <option value="30DAYS">近 30 天</option>
                <option value="ALL">全部歷史時間</option>
              </select>
            </div>

            {/* 排序選擇項目 */}
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ fontSize: "13px", color: "#64748b", fontWeight: 500 }}>排序方式:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                style={{
                  padding: "6px 10px",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  fontSize: "13px",
                  color: "#1e293b",
                  background: "white",
                }}
              >
                <option value="NEWEST">建立時間：最新到最舊</option>
                <option value="OLDEST">建立時間：最舊到最新</option>
                <option value="SEVERITY_HIGH">嚴重程度：由高到低</option>
                <option value="SEVERITY_LOW">嚴重程度：由低到高</option>
                <option value="TYPE">依照類型名稱排序</option>
              </select>
            </div>
          </div>
        </div>

        {/* 表格容器 */}
        <div style={{ overflowX: "auto", width: "100%" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              marginTop: "4px",
              textAlign: "left",
            }}
          >
            <thead>
              <tr style={{ backgroundColor: "#f8fafc", borderBottom: "2px solid #e2e8f0" }}>
                <th
                  style={{
                    padding: "12px 8px",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "#64748b",
                    width: "45%",
                  }}
                >
                  事件名稱
                </th>
                <th
                  style={{
                    padding: "12px 8px",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "#64748b",
                  }}
                >
                  類型
                </th>
                <th
                  style={{
                    padding: "12px 8px",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "#64748b",
                  }}
                >
                  層級
                </th>
                <th
                  style={{
                    padding: "12px 8px",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "#64748b",
                  }}
                >
                  建立時間 (相對)
                </th>
                <th
                  style={{
                    padding: "12px 8px",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "#64748b",
                    textAlign: "right",
                  }}
                >
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredAndSortedEvents.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    style={{
                      padding: "32px 0",
                      color: "#64748b",
                      fontSize: "14px",
                      textAlign: "center",
                    }}
                  >
                    當前篩選條件下，無任何事件紀錄。
                  </td>
                </tr>
              ) : (
                visibleEvents.map((ev) => {
                  const currentNow = new Date();
                  const eventDateObj = new Date(ev.startedAt);
                  const diffInEvMinutes = Math.floor(
                    (currentNow.getTime() - eventDateObj.getTime()) / (1000 * 60),
                  );

                  let evRelativeTime = "";
                  if (diffInEvMinutes >= 0 && diffInEvMinutes < 60) {
                    evRelativeTime = `${diffInEvMinutes} 分鐘前`;
                  } else if (diffInEvMinutes < 1440) {
                    evRelativeTime = `${Math.floor(diffInEvMinutes / 60)} 小時前`;
                  } else {
                    evRelativeTime = `${Math.floor(diffInEvMinutes / 1440)} 天前`;
                  }

                  const evTimeOptions: Intl.DateTimeFormatOptions = {
                    hour: "numeric",
                    minute: "2-digit",
                    hour12: false,
                  };
                  const evDisplayTime = `${eventDateObj.getFullYear()}/${eventDateObj.getMonth() + 1}/${eventDateObj.getDate()} ${eventDateObj.toLocaleTimeString("zh-TW", evTimeOptions)}`;

                  return (
                    <tr
                      key={ev.id}
                      style={{
                        borderBottom: "1px solid #e2e8f0",
                        backgroundColor: ev.closed ? "#f8fafc" : "#ffffff",
                        opacity: ev.closed ? 0.8 : 1,
                        transition: "background-color 0.2s",
                      }}
                    >
                      {/* 事件名稱與動態狀態燈點 */}
                      <td style={{ padding: "14px 8px", verticalAlign: "middle" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span
                            style={{
                              width: "7px",
                              height: "7px",
                              borderRadius: "50%",
                              backgroundColor: ev.closed ? "#94a3b8" : "#22c55e",
                              display: "inline-block",
                              flexShrink: 0,
                            }}
                          />
                          <span
                            style={{
                              fontWeight: ev.closed ? 500 : 600,
                              color: ev.closed ? "#64748b" : "#0f172a",
                              fontSize: "14px",
                            }}
                          >
                            {ev.title}
                          </span>
                        </div>
                      </td>

                      {/* 類型 Badge */}
                      <td style={{ padding: "14px 8px", verticalAlign: "middle" }}>
                        <span
                          style={{
                            backgroundColor: "#e2e8f0",
                            color: "#334155",
                            padding: "4px 8px",
                            borderRadius: "6px",
                            fontSize: "12px",
                            fontWeight: 500,
                          }}
                        >
                          {ev.type}
                        </span>
                      </td>

                      {/* 層級彩色 Badge */}
                      <td style={{ padding: "14px 8px", verticalAlign: "middle" }}>
                        <span style={getSeverityBadgeStyle(ev.severity)}>{ev.severity}</span>
                      </td>

                      {/* 時間與時效性欄位 */}
                      <td
                        style={{
                          padding: "14px 8px",
                          verticalAlign: "middle",
                          color: "#475569",
                          fontSize: "13px",
                        }}
                      >
                        <div
                          style={{
                            fontWeight: ev.closed ? 400 : 600,
                            color: ev.closed ? "#64748b" : "#2563eb",
                          }}
                        >
                          {evRelativeTime}
                        </div>
                        <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px" }}>
                          {evDisplayTime}
                        </div>
                      </td>

                      {/* 結案、開啟按鈕 */}
                      <td
                        style={{ padding: "14px 8px", verticalAlign: "middle", textAlign: "right" }}
                      >
                        <button
                          type="button"
                          onClick={() => toggleEvent(ev)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            background: ev.closed ? "#16a34a" : "#dc2626", // 關閉狀態時點擊用綠色重新開啟，開啟狀態時點擊用紅色結案關閉
                            color: "#ffffff",
                            border: "none",
                            padding: "7px 14px",
                            borderRadius: "6px",
                            fontSize: "13px",
                            fontWeight: 600,
                            cursor: "pointer",
                            boxShadow: !ev.closed
                              ? "0 1px 2px rgba(220, 38, 38, 0.2)"
                              : "0 1px 2px rgba(22, 163, 74, 0.2)",
                            transition: "all 0.2s ease",
                          }}
                          onMouseOver={(e) => {
                            e.currentTarget.style.backgroundColor = ev.closed
                              ? "#15803d"
                              : "#b91c1c";
                          }}
                          onMouseOut={(e) => {
                            e.currentTarget.style.backgroundColor = ev.closed
                              ? "#16a34a"
                              : "#dc2626";
                          }}
                        >
                          {ev.closed ? "開啟" : "關閉"}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 效能過載保護分頁控制鈕 */}
        {filteredAndSortedEvents.length > 10 && (
          <button
            onClick={() => setShowAllEvents((v) => !v)}
            style={{
              marginTop: 16,
              border: 0,
              background: "#f1f5f9",
              color: "#2563eb",
              width: "100%",
              padding: "10px 0",
              borderRadius: "6px",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
              textAlign: "center",
              transition: "background 0.2s",
            }}
          >
            {showAllEvents
              ? "收合歷史事件"
              : `展開其餘 ${filteredAndSortedEvents.length - 10} 筆歷史紀錄`}
          </button>
        )}
      </div>
      )}

      {view === "employees" && <EmployeeManagement />}
    </div>
  );
}
