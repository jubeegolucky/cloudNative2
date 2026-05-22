import type { FastifyInstance } from "fastify";
import bcrypt from "bcrypt";
import { z } from "zod";
import { prisma } from "@nc/db";
import {
  disasterNewsCacheKey,
  mergeRegionNewsConfig,
  type DisasterNewsItem,
  type EarthquakeBox,
  type RegionNewsConfig,
} from "../lib/workAreaDisasterNews.js";

const NEWS_TTL_MS = 5 * 60 * 1000;
const newsCache = new Map<string, { expiresAt: number; items: DisasterNewsItem[] }>();

function requireRole(roles: string[]) {
  return async (req: any, reply: any) => {
    const u = req.user as { role: string };
    if (!roles.includes(u.role)) return reply.code(403).send({ error: "forbidden" });
  };
}

function decodeHtml(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
}

function extractTag(block: string, tag: string): string {
  const matched = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i"));
  return decodeHtml((matched?.[1] ?? "").trim());
}

function parseRss(xml: string, source: string): DisasterNewsItem[] {
  const items = Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/gi));
  const entries = Array.from(xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi));
  const rssItems = items
    .map((m) => m[1])
    .map((raw) => ({
      title: extractTag(raw, "title"),
      link: extractTag(raw, "link"),
      publishedAt: extractTag(raw, "pubDate"),
      summary: extractTag(raw, "description")
        .replace(/<[^>]+>/g, "") // eslint-disable-line sonarjs/slow-regex -- bounded char class
        .trim(),
      source,
    }))
    .filter((item) => item.title && item.link);
  const atomItems = entries
    .map((m) => m[1])
    .map((raw) => {
      const href = raw.match(/<link[^>]*href="([^"]+)"[^>]*\/?>/i)?.[1] ?? "";
      return {
        title: extractTag(raw, "title"),
        link: decodeHtml(href.trim()),
        publishedAt: extractTag(raw, "updated"),
        summary: extractTag(raw, "summary")
          .replace(/<[^>]+>/g, "") // eslint-disable-line sonarjs/slow-regex -- bounded char class
          .trim(),
        source,
      };
    })
    .filter((item) => item.title && item.link);
  return [...rssItems, ...atomItems];
}

async function fetchEarthquakesInBox(box: EarthquakeBox): Promise<DisasterNewsItem[]> {
  const now = new Date();
  const start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const url = new URL("https://earthquake.usgs.gov/fdsnws/event/1/query");
  url.searchParams.set("format", "geojson");
  url.searchParams.set("starttime", start.toISOString().slice(0, 10));
  url.searchParams.set("endtime", now.toISOString().slice(0, 10));
  url.searchParams.set("minmagnitude", "3");
  url.searchParams.set("minlatitude", String(box.minLat));
  url.searchParams.set("maxlatitude", String(box.maxLat));
  url.searchParams.set("minlongitude", String(box.minLon));
  url.searchParams.set("maxlongitude", String(box.maxLon));

  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch_failed_${res.status}`);
  const data = (await res.json()) as {
    features?: Array<{
      properties?: { title?: string; url?: string; time?: number };
    }>;
  };
  return (data.features ?? [])
    .map((f) => ({
      title: f.properties?.title ?? "Earthquake",
      link: f.properties?.url ?? "https://earthquake.usgs.gov/",
      publishedAt: new Date(f.properties?.time ?? Date.now()).toISOString(),
      source: box.label,
      summary: "Magnitude 3+ events in this region (last 24h, USGS).",
    }))
    .slice(0, 10);
}

async function fetchDisasterNews(
  cacheKey: string,
  config: RegionNewsConfig,
): Promise<DisasterNewsItem[]> {
  const cached = newsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.items;

  const settled = await Promise.allSettled(
    config.feeds.map(async (feed) => {
      const res = await fetch(feed.url);
      if (!res.ok) throw new Error(`fetch_failed_${res.status}`);
      const xml = await res.text();
      return parseRss(xml, feed.source);
    }),
  );

  let usgsItems: DisasterNewsItem[] = [];
  if (config.earthquakes) {
    const usgsSettled = await Promise.allSettled([fetchEarthquakesInBox(config.earthquakes)]);
    usgsItems = usgsSettled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
  }

  const allItems = settled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));

  let merged: DisasterNewsItem[];
  if (config.keywordFilter) {
    const filtered = [...allItems, ...usgsItems].filter((item) =>
      config.keywordFilter!.test(`${item.title} ${item.summary}`),
    );
    merged = filtered.length > 0 ? filtered : [...allItems, ...usgsItems];
  } else {
    merged = [...allItems, ...usgsItems];
  }

  const sorted = merged
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .slice(0, 12);

  newsCache.set(cacheKey, { expiresAt: Date.now() + NEWS_TTL_MS, items: sorted });
  return sorted;
}

async function resolveAdminNewsRegion(user: { sub: string; workAreaId?: string | null }): Promise<{
  cacheKey: string;
  countryCode: string;
  workAreaCode: string | null;
  workAreaName: string | null;
}> {
  let workAreaId = user.workAreaId;
  if (workAreaId === undefined) {
    const actor = await prisma.employee.findUnique({
      where: { id: user.sub },
      select: { workAreaId: true },
    });
    workAreaId = actor?.workAreaId ?? null;
  }
  if (!workAreaId) {
    return { cacheKey: "tw", countryCode: "tw", workAreaCode: null, workAreaName: null };
  }
  const area = await prisma.workArea.findUnique({
    where: { id: workAreaId },
    select: { countryCode: true, name: true, code: true },
  });
  const cc = (area?.countryCode ?? "tw").toLowerCase();
  const workAreaCode = area?.code ?? null;
  const cacheKey = disasterNewsCacheKey(workAreaCode, cc);
  return { cacheKey, countryCode: cc, workAreaCode, workAreaName: area?.name ?? null };
}

export async function adminRoutes(app: FastifyInstance) {
  app.get(
    "/feeds/disaster-news",
    { preHandler: [app.authenticate, requireRole(["ADMIN"])] },
    async (req, reply) => {
      const jwt = req.user as { sub: string; workAreaId?: string | null };
      const region = await resolveAdminNewsRegion(jwt);
      const config = mergeRegionNewsConfig(region.workAreaCode, region.countryCode);
      const items = await fetchDisasterNews(region.cacheKey, config);
      if (items.length === 0) {
        return reply.code(503).send({ error: "news_source_unavailable" });
      }
      return {
        items,
        fetchedAt: new Date().toISOString(),
        region: {
          countryCode: region.countryCode,
          workAreaCode: region.workAreaCode,
          workAreaName: region.workAreaName,
        },
      };
    },
  );

  app.get("/employees", { preHandler: [app.authenticate, requireRole(["ADMIN"])] }, async (req) => {
    const u = req.user as { sub: string; companyId: string; workAreaId?: string | null };
    let workAreaId = u.workAreaId;
    if (workAreaId === undefined) {
      const actor = await prisma.employee.findUnique({
        where: { id: u.sub },
        select: { workAreaId: true },
      });
      workAreaId = actor?.workAreaId ?? null;
    }
    // Super-admin (workAreaId null) sees company-wide; region admin filtered to own WorkArea.
    const where = workAreaId ? { companyId: u.companyId, workAreaId } : { companyId: u.companyId };
    const rows = await prisma.employee.findMany({
      where,
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        role: true,
        deptId: true,
        active: true,
        createdAt: true,
        department: { select: { name: true } },
        workArea: { select: { id: true, code: true, name: true, countryCode: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      name: row.name,
      phone: row.phone,
      role: row.role,
      deptId: row.deptId,
      deptName: row.department.name,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      workAreaId: row.workArea?.id ?? null,
      workAreaCode: row.workArea?.code ?? null,
      workAreaName: row.workArea?.name ?? null,
      countryCode: row.workArea?.countryCode ?? null,
    }));
  });

  // ── Employee CRUD (Admin 在自己 WorkArea 內維護員工) ─────────────────────────
  const createEmployeeSchema = z.object({
    email: z.string().email(),
    name: z.string().min(1).max(80),
    phone: z.string().max(40).optional(),
    deptId: z.string().min(1),
    role: z.enum(["EMPLOYEE", "MANAGER", "ADMIN"]).default("EMPLOYEE"),
    password: z.string().min(8).max(128),
  });

  const patchEmployeeSchema = z.object({
    name: z.string().min(1).max(80).optional(),
    phone: z.string().max(40).nullable().optional(),
    deptId: z.string().min(1).optional(),
    role: z.enum(["EMPLOYEE", "MANAGER", "ADMIN"]).optional(),
    active: z.boolean().optional(),
    // password: z.string().min(8).max(128).optional(),
  });

  async function resolveAdminWorkArea(
    sub: string,
    cachedWorkAreaId?: string | null,
  ): Promise<string | null> {
    if (cachedWorkAreaId !== undefined) return cachedWorkAreaId;
    const actor = await prisma.employee.findUnique({
      where: { id: sub },
      select: { workAreaId: true },
    });
    return actor?.workAreaId ?? null;
  }

  app.post(
    "/employees",
    { preHandler: [app.authenticate, requireRole(["ADMIN"])] },
    async (req, reply) => {
      const parsed = createEmployeeSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
      }
      const u = req.user as { sub: string; companyId: string; workAreaId?: string | null };
      // Region admin → new employee inherits admin's WorkArea
      // Super-admin (no WorkArea) → new employee has no WorkArea (null, can be set later)
      const workAreaId = await resolveAdminWorkArea(u.sub, u.workAreaId);

      const dept = await prisma.department.findFirst({
        where: { id: parsed.data.deptId, companyId: u.companyId },
        select: { id: true },
      });
      if (!dept) return reply.code(400).send({ error: "invalid_dept" });

      const existing = await prisma.employee.findUnique({
        where: { email: parsed.data.email },
        select: { id: true },
      });
      if (existing) return reply.code(409).send({ error: "email_in_use" });

      const passwordHash = await bcrypt.hash(parsed.data.password, 10);
      const created = await prisma.employee.create({
        data: {
          email: parsed.data.email,
          name: parsed.data.name,
          phone: parsed.data.phone,
          role: parsed.data.role,
          deptId: parsed.data.deptId,
          companyId: u.companyId,
          workAreaId,
          passwordHash,
        },
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          role: true,
          deptId: true,
          active: true,
        },
      });
      await prisma.auditLog.create({
        data: {
          actorId: u.sub,
          action: "employee.create",
          target: created.id,
          metadata: { email: created.email, role: created.role },
        },
      });
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/employees/:id",
    { preHandler: [app.authenticate, requireRole(["ADMIN"])] },
    async (req, reply) => {
      const parsed = patchEmployeeSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
      }
      const { id } = req.params as { id: string };
      const u = req.user as { sub: string; companyId: string; workAreaId?: string | null };
      const workAreaId = await resolveAdminWorkArea(u.sub, u.workAreaId);

      // Super-admin (workAreaId null) can target any employee in the company.
      // Region admin can only target employees in their own WorkArea.
      const target = await prisma.employee.findFirst({
        where: workAreaId
          ? { id, companyId: u.companyId, workAreaId }
          : { id, companyId: u.companyId },
        select: { id: true, role: true },
      });
      if (!target) return reply.code(404).send({ error: "employee_not_found" });

      if (parsed.data.deptId) {
        const dept = await prisma.department.findFirst({
          where: { id: parsed.data.deptId, companyId: u.companyId },
          select: { id: true },
        });
        if (!dept) return reply.code(400).send({ error: "invalid_dept" });
      }

      const data: Record<string, unknown> = {};
      if (parsed.data.name !== undefined) data.name = parsed.data.name;
      if (parsed.data.phone !== undefined) data.phone = parsed.data.phone;
      if (parsed.data.deptId !== undefined) data.deptId = parsed.data.deptId;
      if (parsed.data.role !== undefined) data.role = parsed.data.role;
      if (parsed.data.active !== undefined) data.active = parsed.data.active;

      const updated = await prisma.employee.update({
        where: { id },
        data,
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          role: true,
          deptId: true,
          active: true,
        },
      });
      await prisma.auditLog.create({
        data: {
          actorId: u.sub,
          action: "employee.update",
          target: id,
          metadata: Object.keys(parsed.data).reduce<Record<string, boolean>>((acc, k) => {
            acc[k] = true;
            return acc;
          }, {}),
        },
      });
      return updated;
    },
  );

  app.delete(
    "/employees/:id",
    { preHandler: [app.authenticate, requireRole(["ADMIN"])] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const u = req.user as { sub: string; companyId: string; workAreaId?: string | null };
      if (id === u.sub) return reply.code(400).send({ error: "cannot_disable_self" });

      const workAreaId = await resolveAdminWorkArea(u.sub, u.workAreaId);

      const target = await prisma.employee.findFirst({
        where: workAreaId
          ? { id, companyId: u.companyId, workAreaId }
          : { id, companyId: u.companyId },
        select: { id: true },
      });
      if (!target) return reply.code(404).send({ error: "employee_not_found" });

      // Soft delete: keep audit/report trail intact, just deactivate the account.
      await prisma.employee.update({ where: { id }, data: { active: false } });
      await prisma.auditLog.create({
        data: { actorId: u.sub, action: "employee.disable", target: id },
      });
      return reply.code(204).send();
    },
  );

  app.get(
    "/departments",
    { preHandler: [app.authenticate, requireRole(["ADMIN"])] },
    async (req) => {
      const u = req.user as { companyId: string };
      return prisma.department.findMany({
        where: { companyId: u.companyId },
        select: { id: true, name: true, parentId: true },
        orderBy: { name: "asc" },
      });
    },
  );

  // Reminder activity — demonstrates the auto-reminder feature is alive
  app.get(
    "/events/:id/reminders",
    { preHandler: [app.authenticate, requireRole(["ADMIN"])] },
    async (req, reply) => {
      const { id: eventId } = req.params as { id: string };
      const u = req.user as { companyId: string };
      const event = await prisma.event.findFirst({
        where: { id: eventId, companyId: u.companyId },
        select: { id: true },
      });
      if (!event) return reply.code(404).send({ error: "event_not_found" });

      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const grouped = await prisma.notificationLog.groupBy({
        by: ["channel", "status"],
        where: { eventId, createdAt: { gte: since } },
        _count: { _all: true },
      });
      const recent = await prisma.notificationLog.findMany({
        where: { eventId, createdAt: { gte: since } },
        select: {
          id: true,
          channel: true,
          status: true,
          createdAt: true,
          employee: { select: { name: true, email: true, role: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      return {
        summary: grouped.map((g) => ({
          channel: g.channel,
          status: g.status,
          count: g._count._all,
        })),
        recent,
      };
    },
  );

  // 員工修改個人密碼
  const changePasswordSchema = z.object({
    oldPassword: z.string().min(1),
    newPassword: z.string().min(8).max(128),
  });

  app.post("/auth/change-password", { preHandler: [app.authenticate] }, async (req, reply) => {
    const u = req.user as { sub: string };

    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }

    const employee = await prisma.employee.findUnique({
      where: { id: u.sub },
      select: { id: true, passwordHash: true, email: true },
    });
    if (!employee) return reply.code(404).send({ error: "user_not_found" });

    // 比對舊密碼是否正確
    const isMatch = await bcrypt.compare(parsed.data.oldPassword, employee.passwordHash);
    if (!isMatch) {
      return reply.code(400).send({ error: "incorrect_old_password" });
    }

    // 把新密碼雜湊 (Cost = 10)
    const newHash = await bcrypt.hash(parsed.data.newPassword, 10);

    // 更新進資料庫
    await prisma.employee.update({
      where: { id: u.sub },
      data: { passwordHash: newHash },
    });

    await prisma.auditLog.create({
      data: {
        actorId: u.sub,
        action: "employee.change_own_password",
        target: u.sub,
        metadata: { email: employee.email },
      },
    });

    return { success: true, message: "password_updated_successfully" };
  });
}
