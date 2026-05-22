import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "./auth";
import { UI_LANGUAGES, SUPPORTED_LANGUAGES } from "./languages";
import { API_BASE } from "./api";
import Login from "./pages/Login";
import Report from "./pages/Report";
import Dashboard from "./pages/Dashboard";
import Admin from "./pages/Admin";

type Tab =
  | "report"
  | "dashboard"
  | "admin-create"
  | "admin-events"
  | "admin-employees";

const ADMIN_TABS: Tab[] = ["admin-create", "admin-events", "admin-employees"];

export default function App() {
  const { t, i18n } = useTranslation();

  const { user, loading, logout, token } = useAuth() as any;
  const [tab, setTab] = useState<Tab>("report");

  // 密碼彈窗與下拉選單狀態控制
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // 密碼欄位狀態管理
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // 關閉彈窗並清除所有輸入狀態
  const closeModalAndReset = () => {
    setOldPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowOldPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setIsModalOpen(false);
  };

  // 點擊選單外部自動關閉下拉選單的機制
  const dropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  if (loading) return <div style={{ padding: 40 }}>Loading…</div>;
  if (!user) return <Login />;

  const isAdmin = user.role === "ADMIN";
  const canDash = user.role === "MANAGER";
  let activeTab = tab;
  if (isAdmin) {
    if (!ADMIN_TABS.includes(tab)) activeTab = "admin-create";
  } else if (!canDash && tab !== "report") {
    activeTab = "report";
  }
  const headerLang = SUPPORTED_LANGUAGES.includes(
    i18n.language as (typeof SUPPORTED_LANGUAGES)[number],
  )
    ? i18n.language
    : "zh-TW";

  const avatarText = user.name ? user.name.substring(0, 2) : "UI";

  // 提交修改密碼
  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      alert("新密碼與確認密碼不一致！");
      return;
    }

    try {
      const activeToken = token || localStorage.getItem("token") || "";

      const res = await fetch(`${API_BASE}/auth/change-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify({
          oldPassword,
          newPassword,
        }),
      });

      // 攔截身分驗證失效 (Token 過期或未帶上)
      if (res.status === 401 || res.status === 403) {
        alert("登入憑證已失效，請重新登入系統。");
        return;
      }

      const data = await res.json();

      if (!res.ok) {
        if (data.error === "incorrect_old_password") {
          alert("目前舊密碼輸入錯誤，請重新確認。");
        } else {
          alert(`密碼修改失敗：${data.error || "伺服器內部錯誤"}`);
        }
        return;
      }

      alert("密碼修改成功！下次登入請使用新密碼。");
      closeModalAndReset();
    } catch (err) {
      console.error(err);
      alert("網路連線失敗，無法連接至伺服器。");
    }
  };

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>{t("appTitle")}</h1>
          <div style={{ fontSize: 12, opacity: 0.85 }}>
            {t("welcome", { name: user.name })} · {t(`role.${user.role}`)} · {user.deptName}
          </div>
        </div>
        <div className="right" style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <select value={headerLang} onChange={(e) => i18n.changeLanguage(e.target.value)}>
            {UI_LANGUAGES.map(({ code, label }) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>

          <div ref={dropdownRef} style={{ position: "relative" }}>
            <button
              type="button"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              style={{
                width: 36,
                height: 36,
                borderRadius: "50%",
                background: "#2563eb",
                color: "white",
                border: "none",
                fontWeight: "bold",
                fontSize: 13,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                textTransform: "uppercase",
                boxShadow: "0 2px 4px rgba(0,0,0,0.1)",
              }}
            >
              {avatarText}
            </button>

            {isDropdownOpen && (
              <div
                style={{
                  position: "absolute",
                  right: 0,
                  top: "42px",
                  background: "white",
                  boxShadow:
                    "0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)",
                  borderRadius: 8,
                  padding: "4px",
                  width: 140,
                  zIndex: 99,
                  border: "1px solid #e2e8f0",
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(true);
                    setIsDropdownOpen(false);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    width: "100%",
                    padding: "8px 12px",
                    background: "none",
                    border: "none",
                    textAlign: "left",
                    fontSize: 13,
                    color: "#334155",
                    cursor: "pointer",
                    borderRadius: 6,
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "#f1f5f9")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                  修改密碼
                </button>
                <button
                  type="button"
                  onClick={logout}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    width: "100%",
                    padding: "8px 12px",
                    background: "none",
                    border: "none",
                    textAlign: "left",
                    fontSize: 13,
                    color: "#ef4444",
                    cursor: "pointer",
                    borderRadius: 6,
                    borderTop: "1px solid #f1f5f9",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "#fef2f2")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
                >
                  登出系統
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <nav
        style={{
          display: "flex",
          gap: 8,
          marginBottom: 16,
          background: "white",
          padding: 6,
          borderRadius: 10,
        }}
      >
        {isAdmin ? (
          <>
            <TabBtn
              active={activeTab === "admin-create"}
              onClick={() => setTab("admin-create")}
            >
              {t("createEvent")}
            </TabBtn>
            <TabBtn
              active={activeTab === "admin-events"}
              onClick={() => setTab("admin-events")}
            >
              {t("adminEventManagement")}
            </TabBtn>
            <TabBtn
              active={activeTab === "admin-employees"}
              onClick={() => setTab("admin-employees")}
            >
              {t("adminEmployeeManagement")}
            </TabBtn>
          </>
        ) : (
          <>
            <TabBtn active={activeTab === "report"} onClick={() => setTab("report")}>
              {t("openEvents")}
            </TabBtn>
            {canDash && (
              <TabBtn active={activeTab === "dashboard"} onClick={() => setTab("dashboard")}>
                {t("dashboard")}
              </TabBtn>
            )}
          </>
        )}
      </nav>

      {!isAdmin && activeTab === "report" && <Report />}
      {activeTab === "dashboard" && canDash && <Dashboard />}
      {isAdmin && activeTab === "admin-create" && <Admin view="create" />}
      {isAdmin && activeTab === "admin-events" && <Admin view="events" />}
      {isAdmin && activeTab === "admin-employees" && <Admin view="employees" />}

      {/* 修改密碼彈窗 (Modal UI) */}
      {isModalOpen && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(15, 23, 42, 0.6)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
          }}
        >
          <div
            className="login-card"
            style={{
              width: "100%",
              maxWidth: "400px",
              padding: "24px",
              background: "white",
              borderRadius: "12px",
              boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1)",
            }}
          >
            <h2
              style={{ fontSize: "20px", fontWeight: 700, marginBottom: "4px", color: "#0f172a" }}
            >
              修改您的密碼
            </h2>
            <p style={{ fontSize: "13px", color: "#64748b", marginBottom: "20px" }}>
              為了確保資安，請定期更換密碼。
            </p>

            <form onSubmit={handlePasswordChange}>
              {/* 1. 舊密碼 */}
              <div className="field" style={{ position: "relative", marginBottom: "16px" }}>
                <label
                  style={{
                    display: "block",
                    marginBottom: "6px",
                    fontSize: "13px",
                    fontWeight: 500,
                  }}
                >
                  目前舊密碼
                </label>
                <input
                  type={showOldPassword ? "text" : "password"}
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  required
                  style={{ width: "100%", paddingRight: "40px", boxSizing: "border-box" }}
                />
                <button
                  type="button"
                  onClick={() => setShowOldPassword(!showOldPassword)}
                  style={{
                    position: "absolute",
                    right: "12px",
                    bottom: "10px",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "#64748b",
                  }}
                >
                  {showOldPassword ? <EyeOpenIcon /> : <EyeCloseIcon />}
                </button>
              </div>

              {/* 2. 新密碼 */}
              <div className="field" style={{ position: "relative", marginBottom: "16px" }}>
                <label
                  style={{
                    display: "block",
                    marginBottom: "6px",
                    fontSize: "13px",
                    fontWeight: 500,
                  }}
                >
                  設定新密碼
                </label>
                <input
                  type={showNewPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  style={{ width: "100%", paddingRight: "40px", boxSizing: "border-box" }}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  style={{
                    position: "absolute",
                    right: "12px",
                    bottom: "10px",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "#64748b",
                  }}
                >
                  {showNewPassword ? <EyeOpenIcon /> : <EyeCloseIcon />}
                </button>
              </div>

              {/* 3. 確認新密碼 */}
              <div className="field" style={{ position: "relative", marginBottom: "24px" }}>
                <label
                  style={{
                    display: "block",
                    marginBottom: "6px",
                    fontSize: "13px",
                    fontWeight: 500,
                  }}
                >
                  再次確認新密碼
                </label>
                <input
                  type={showConfirmPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  style={{ width: "100%", paddingRight: "40px", boxSizing: "border-box" }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  style={{
                    position: "absolute",
                    right: "12px",
                    bottom: "10px",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "#64748b",
                  }}
                >
                  {showConfirmPassword ? <EyeOpenIcon /> : <EyeCloseIcon />}
                </button>
              </div>

              {/* 按鈕操作區 */}
              <div style={{ display: "flex", gap: "12px", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  onClick={closeModalAndReset} /* 🚀 改呼叫徹底擦乾淨函式 */
                  style={{
                    padding: "8px 16px",
                    background: "#f1f5f9",
                    color: "#475569",
                    border: "none",
                    borderRadius: "6px",
                    cursor: "pointer",
                    fontSize: "14px",
                    fontWeight: 600,
                  }}
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  style={{
                    padding: "8px 16px",
                    borderRadius: "6px",
                    fontSize: "14px",
                    fontWeight: 600,
                    margin: 0,
                    width: "auto",
                  }}
                >
                  確認修改
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function TabBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        flex: 1,
        padding: "10px 16px",
        background: active ? "#0b2540" : "transparent",
        color: active ? "white" : "#475569",
        border: 0,
        borderRadius: 8,
        fontWeight: 600,
      }}
    >
      {children}
    </button>
  );
}

function EyeOpenIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeCloseIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}
