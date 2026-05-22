import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import sensible from "@fastify/sensible";
// fastify-metrics exports as CommonJS; pick the named/default export at runtime.
import metricsPluginModule from "fastify-metrics";
const metricsPlugin = (metricsPluginModule as { default?: unknown }).default ?? metricsPluginModule;
import { prisma } from "@nc/db";
import { env } from "./env.js";
import { authRoutes } from "./routes/auth.js";
import { eventRoutes } from "./routes/events.js";
import { streamRoutes } from "./routes/streams.js";
import { adminRoutes } from "./routes/admin.js";
import { clearReminderSchedule, redisConnection } from "./queue.js";

const app = Fastify({
  logger: {
    transport: env.NODE_ENV === "development" ? { target: "pino-pretty" } : undefined,
  },
});

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (req: any, reply: any) => Promise<void>;
  }
}

async function main() {
  await app.register(cors, { origin: env.CORS_ORIGINS, credentials: true });
  await app.register(sensible);
  await app.register(jwt, { secret: env.JWT_SECRET });
  await app.register(metricsPlugin as never, {
    endpoint: "/metrics",
    routeMetrics: { enabled: true },
  });

  app.decorate("authenticate", async (req: any, reply: any) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "unauthorized" });
    }
  });

  // Health probes (for k8s)
  app.get("/healthz", async () => ({ ok: true }));
  // /readyz pings DB + Redis so it fails (503) when downstream deps are unreachable.
  app.get("/readyz", async (_req, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (err) {
      app.log.error({ err }, "readyz: db ping failed");
      return reply.code(503).send({ ok: false, deps: { db: "down" } });
    }
    try {
      const pong = await redisConnection.ping();
      if (pong !== "PONG") throw new Error(`unexpected reply: ${pong}`);
    } catch (err) {
      app.log.error({ err }, "readyz: redis ping failed");
      return reply.code(503).send({ ok: false, deps: { redis: "down" } });
    }
    return { ok: true, deps: { db: "up", redis: "up" } };
  });

  await app.register(authRoutes);
  await app.register(eventRoutes);
  await app.register(streamRoutes);
  await app.register(adminRoutes);

  await app.listen({ port: env.PORT, host: "0.0.0.0" });
  app.log.info(`API listening on :${env.PORT}`);

  // Auto reminder schedule is disabled to preserve LINE free-tier quota.
  // Reminders fire only via POST /reminders/trigger (manual demo trigger).
  // Clear any leftover repeatable from previous deployments.
  try {
    await clearReminderSchedule();
    app.log.info("reminder schedule cleared (manual trigger only)");
  } catch (err) {
    app.log.error({ err }, "failed to clear reminder schedule");
  }
}

main().catch((e) => {
  app.log.error(e);
  process.exit(1);
});
