const BASE = "/api";

export const API_BASE = BASE;

function tokenHeader(): Record<string, string> {
  const t = localStorage.getItem("token");
  return t ? { Authorization: `Bearer ${t}` } : {};
}

async function req<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const hasBody = init.body !== undefined && init.body !== null;
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...tokenHeader(),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return undefined as T;
  }
  return res.json();
}

export type User = {
  id: string;
  email: string;
  name: string;
  role: "EMPLOYEE" | "MANAGER" | "ADMIN";
  deptId: string;
  deptName: string;
  lang: string;
  workAreaId?: string | null;
  /** Seed `WorkArea.code` (e.g. us-ca, jp-yokohama) */
  workAreaCode?: string | null;
};

export type EventRow = {
  id: string;
  type: string;
  severity: string;
  title: string;
  closed: boolean;
  startedAt: string;
};

export type StatsRow = {
  empId: string;
  name: string;
  email: string;
  phone: string | null;
  deptId: string;
  status: "SAFE" | "NEED_HELP" | "INJURED" | "UNREPORTED";
  message: string | null;
  location: string | null;
  reportedAt: string | null;
};

export type StatsResponse = {
  event: { id: string; title: string; type: string; severity: string; closed: boolean };
  total: number;
  safe: number;
  needHelp: number;
  injured: number;
  unreported: number;
  percentReported: number;
  rows: StatsRow[];
};

export type DisasterNewsItem = {
  title: string;
  link: string;
  publishedAt: string;
  source: string;
  summary: string;
};

export type EmployeeRow = {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: "EMPLOYEE" | "MANAGER" | "ADMIN";
  deptId: string;
  deptName?: string;
  active: boolean;
  createdAt?: string;
  workAreaId?: string | null;
  workAreaCode?: string | null;
  workAreaName?: string | null;
  countryCode?: string | null;
};

export type DepartmentRow = {
  id: string;
  name: string;
  parentId: string | null;
};

export type EmployeeCreatePayload = {
  email: string;
  name: string;
  phone?: string;
  deptId: string;
  role: "EMPLOYEE" | "MANAGER" | "ADMIN";
  password: string;
};

export type EmployeePatchPayload = Partial<{
  name: string;
  phone: string | null;
  deptId: string;
  role: "EMPLOYEE" | "MANAGER" | "ADMIN";
  active: boolean;
  password: string;
}>;

export const api = {
  login: (email: string, password: string) =>
    req<{ token: string; user: User }>("/sessions", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  me: () => req<User>("/me"),
  openEvents: () => req<EventRow[]>("/events?closed=false"),
  submitReport: (eventId: string, status: string, message?: string, location?: string) =>
    req<{ accepted: boolean }>(`/events/${eventId}/reports`, {
      method: "POST",
      body: JSON.stringify({ status, message, location }),
    }),
  stats: (eventId: string) => req<StatsResponse>(`/events/${eventId}/stats`),
  myReports: () => req<any[]>("/me/reports"),
  adminEvents: () => req<EventRow[]>("/events"),
  createEvent: (data: { type: string; severity: string; title: string; scope?: any }) =>
    req<EventRow>("/events", {
      method: "POST",
      body: JSON.stringify({ scope: { all: true }, ...data }),
    }),
  closeEvent: (id: string) =>
    req(`/events/${id}`, { method: "PATCH", body: JSON.stringify({ closed: true }) }),
  reopenEvent: (id: string) =>
    req(`/events/${id}`, { method: "PATCH", body: JSON.stringify({ closed: false }) }),
  adminDisasterNews: () =>
    req<{
      items: DisasterNewsItem[];
      fetchedAt: string;
      region?: { countryCode: string; workAreaCode: string | null; workAreaName: string | null };
    }>("/feeds/disaster-news"),
  adminEmployees: () => req<EmployeeRow[]>("/employees"),
  adminDepartments: () => req<DepartmentRow[]>("/departments"),
  adminCreateEmployee: (data: EmployeeCreatePayload) =>
    req<EmployeeRow>("/employees", { method: "POST", body: JSON.stringify(data) }),
  adminUpdateEmployee: (id: string, data: EmployeePatchPayload) =>
    req<EmployeeRow>(`/employees/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  adminResetPassword: (id: string) =>
    req<{ success: boolean; temporaryPassword: string }>(`/employees/${id}/reset-password`, {
      method: "POST",
    }),
  adminDisableEmployee: (id: string) => req<void>(`/employees/${id}`, { method: "DELETE" }),
  adminTriggerReminders: () =>
    req<{ accepted: boolean; jobId: string }>("/reminders/trigger", { method: "POST" }),
  adminReminders: (eventId: string) =>
    req<{
      summary: Array<{ channel: string; status: string; count: number }>;
      recent: Array<{
        id: string;
        channel: string;
        status: string;
        createdAt: string;
        employee: { name: string; email: string; role: string };
      }>;
    }>(`/events/${eventId}/reminders`),
};
