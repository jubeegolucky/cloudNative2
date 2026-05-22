import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "@nc/db";
import { reportQueue, triggerReminderScanNow, type ReportJob } from "../queue.js";

const createEventSchema = z.object({
  type: z.enum(["EARTHQUAKE", "TYPHOON", "FIRE", "SECURITY", "OTHER"]),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  title: z.string().min(1),
  scope: z.record(z.any()).default({ all: true }),
});

const patchEventSchema = z.object({
  closed: z.boolean(),
});

const createReportSchema = z.object({
  status: z.enum(["SAFE", "NEED_HELP", "INJURED"]),
  message: z.string().max(500).optional(),
  location: z.string().max(200).optional(),
});

function requireRole(roles: string[]) {
  return async (req: any, reply: any) => {
    const u = req.user as { role: string };
    if (!roles.includes(u.role)) return reply.code(403).send({ error: "forbidden" });
  };
}

/** Dashboard table: admins first, then managers, then employees; tie-break by email. */
const DASHBOARD_ROLE_ORDER: Record<string, number> = { ADMIN: 0, MANAGER: 1, EMPLOYEE: 2 };

function sortEmployeesForDashboard<T extends { role: string; email: string }>(emps: T[]): T[] {
  return [...emps].sort((a, b) => {
    const ra = DASHBOARD_ROLE_ORDER[a.role] ?? 99;
    const rb = DASHBOARD_ROLE_ORDER[b.role] ?? 99;
    if (ra !== rb) return ra - rb;
    return a.email.localeCompare(b.email);
  });
}

/**
 * Tiny in-memory cache for "is this event open + in my company".
 * Cuts the per-/reports Neon round-trip (Tokyo↔Singapore ~70ms) out of the hot path
 * so 削峰設計 actually benefits from being non-DB. Event lifecycle (open/close) is
 * minutes-to-hours, 30s TTL is more than enough freshness.
 */
type CachedEvent = { companyId: string; closed: boolean };
const eventCache = new Map<string, { expiresAt: number; value: CachedEvent | null }>();
const EVENT_CACHE_TTL_MS = 30_000;

async function getEventCached(eventId: string): Promise<CachedEvent | null> {
  const hit = eventCache.get(eventId);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { companyId: true, closed: true },
  });
  eventCache.set(eventId, { expiresAt: Date.now() + EVENT_CACHE_TTL_MS, value: event });
  return event;
}

async function descendantDeptIds(rootId: string): Promise<string[]> {
  const ids: string[] = [rootId];
  let frontier = [rootId];
  while (frontier.length) {
    const kids = await prisma.department.findMany({
      where: { parentId: { in: frontier } },
      select: { id: true },
    });
    const kidIds = kids.map((k) => k.id);
    if (kidIds.length === 0) break;
    ids.push(...kidIds);
    frontier = kidIds;
  }
  return ids;
}

export async function eventRoutes(app: FastifyInstance) {
  // Register specific paths before generic /events/:id
  app.get("/events/:id/stats", { preHandler: [app.authenticate] }, async (req, reply) => {
    const user = req.user as {
      sub: string;
      role: "EMPLOYEE" | "MANAGER" | "ADMIN";
      companyId: string;
      deptId: string;
      workAreaId?: string | null;
    };
    const { id: eventId } = req.params as { id: string };

    const event = await prisma.event.findUnique({ where: { id: eventId } });
    if (!event || event.companyId !== user.companyId) {
      return reply.code(404).send({ error: "event_not_found" });
    }

    const empWhere: Record<string, unknown> = { companyId: user.companyId, active: true };
    if (user.role === "EMPLOYEE") {
      empWhere.id = user.sub;
    } else if (user.role === "MANAGER") {
      const deptIds = await descendantDeptIds(user.deptId);
      empWhere.deptId = { in: deptIds };
    } else if (user.role === "ADMIN") {
      // ADMIN scope:
      //   workAreaId set    → region admin, sees employees of that WorkArea
      //   workAreaId null   → super-admin (company-wide), sees ALL employees
      // This satisfies the PDF requirement that an Admin sees the full company while
      // still allowing per-region admin staffing.
      let workAreaId = user.workAreaId;
      if (workAreaId === undefined) {
        const actor = await prisma.employee.findUnique({
          where: { id: user.sub },
          select: { workAreaId: true },
        });
        workAreaId = actor?.workAreaId ?? null;
      }
      if (workAreaId) {
        empWhere.workAreaId = workAreaId;
      }
      // else: leave empWhere as company-scoped only (super-admin view).
    }

    const scopedEmps = sortEmployeesForDashboard(
      await prisma.employee.findMany({
        where: empWhere as any,
        select: { id: true, name: true, email: true, phone: true, deptId: true, role: true },
      }),
    );
    const empIds = scopedEmps.map((e) => e.id);

    const reports = await prisma.report.findMany({
      where: { eventId, empId: { in: empIds } },
      select: { empId: true, status: true, reportedAt: true, message: true, location: true },
    });
    const reportMap = new Map(reports.map((r) => [r.empId, r]));

    let safe = 0,
      needHelp = 0,
      injured = 0,
      unreported = 0;
    const rows = scopedEmps.map((e) => {
      const r = reportMap.get(e.id);
      if (!r) unreported++;
      else if (r.status === "SAFE") safe++;
      else if (r.status === "NEED_HELP") needHelp++;
      else if (r.status === "INJURED") injured++;
      return {
        empId: e.id,
        name: e.name,
        email: e.email,
        phone: e.phone,
        deptId: e.deptId,
        status: r?.status ?? "UNREPORTED",
        message: r?.message ?? null,
        location: r?.location ?? null,
        reportedAt: r?.reportedAt ?? null,
      };
    });

    const total = scopedEmps.length;
    return {
      event: {
        id: event.id,
        title: event.title,
        type: event.type,
        severity: event.severity,
        closed: event.closed,
      },
      total,
      safe,
      needHelp,
      injured,
      unreported,
      percentReported: total === 0 ? 0 : Math.round(((total - unreported) / total) * 1000) / 10,
      rows,
    };
  });

  app.post("/events/:eventId/reports", { preHandler: [app.authenticate] }, async (req, reply) => {
    const parsed = createReportSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }
    const { eventId } = req.params as { eventId: string };
    const user = req.user as { sub: string; companyId: string };
    const cached = await getEventCached(eventId);
    if (!cached || cached.companyId !== user.companyId || cached.closed) {
      return reply.code(404).send({ error: "event_not_found" });
    }
    const job: ReportJob = {
      eventId,
      empId: user.sub,
      status: parsed.data.status,
      message: parsed.data.message,
      location: parsed.data.location,
      reportedAt: new Date().toISOString(),
    };
    await reportQueue.add("report", job);
    return reply.code(202).send({ accepted: true });
  });

  app.get("/events", { preHandler: [app.authenticate] }, async (req, reply) => {
    const user = req.user as { role: string; companyId: string };
    const closedParam = (req.query as { closed?: string }).closed;

    if (user.role !== "ADMIN") {
      if (closedParam === "true") {
        return reply.code(403).send({ error: "forbidden" });
      }
      return prisma.event.findMany({
        where: { companyId: user.companyId, closed: false },
        orderBy: { startedAt: "desc" },
      });
    }

    if (closedParam === undefined) {
      return prisma.event.findMany({
        where: { companyId: user.companyId },
        orderBy: { startedAt: "desc" },
      });
    }
    if (closedParam !== "true" && closedParam !== "false") {
      return reply.code(400).send({ error: "invalid_query", hint: "closed must be true or false" });
    }
    return prisma.event.findMany({
      where: { companyId: user.companyId, closed: closedParam === "true" },
      orderBy: { startedAt: "desc" },
    });
  });

  app.post(
    "/events",
    { preHandler: [app.authenticate, requireRole(["ADMIN"])] },
    async (req, reply) => {
      const parsed = createEventSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
      }
      const u = req.user as { sub: string; companyId: string };
      const ev = await prisma.event.create({
        data: { ...parsed.data, createdBy: u.sub, companyId: u.companyId },
      });
      await prisma.auditLog.create({
        data: { actorId: u.sub, action: "event.create", target: ev.id, metadata: parsed.data },
      });
      return reply.code(201).send(ev);
    },
  );

  app.patch(
    "/events/:id",
    { preHandler: [app.authenticate, requireRole(["ADMIN"])] },
    async (req, reply) => {
      const parsed = patchEventSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
      }
      const { id } = req.params as { id: string };
      const u = req.user as { sub: string; companyId: string };
      const target = await prisma.event.findFirst({ where: { id, companyId: u.companyId } });
      if (!target) return reply.code(404).send({ error: "event_not_found" });

      const { closed } = parsed.data;
      const ev = await prisma.event.update({
        where: { id },
        data: closed ? { closed: true, endedAt: new Date() } : { closed: false, endedAt: null },
      });
      await prisma.auditLog.create({
        data: {
          actorId: u.sub,
          action: closed ? "event.close" : "event.reopen",
          target: id,
        },
      });
      return ev;
    },
  );

  // Manual trigger for reminder.scan. Auto-schedule is disabled to preserve LINE
  // free-tier quota; this endpoint lets ADMINs fire one scan on demand during demo.
  app.post(
    "/reminders/trigger",
    { preHandler: [app.authenticate, requireRole(["ADMIN"])] },
    async (req, reply) => {
      const u = req.user as { sub: string };
      const jobId = await triggerReminderScanNow();
      await prisma.auditLog.create({
        data: { actorId: u.sub, action: "reminder.trigger", target: jobId },
      });
      return reply.code(202).send({ accepted: true, jobId });
    },
  );
}
