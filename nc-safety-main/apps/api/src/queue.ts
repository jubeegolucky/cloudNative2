import { Queue } from "bullmq";
import { Redis as IORedis } from "ioredis";
import { env } from "./env.js";

export const redisConnection = new IORedis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
});

export const reportQueue = new Queue("report.new", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});

/** Reminder scan: worker iterates open events, creates NotificationLog rows for unreported employees. */
export const reminderQueue = new Queue("reminder.scan", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: 100,
    removeOnFail: 100,
  },
});

export type ReportJob = {
  eventId: string;
  empId: string;
  status: "SAFE" | "NEED_HELP" | "INJURED";
  message?: string;
  location?: string;
  reportedAt: string;
};

/**
 * Remove any pre-existing repeatable reminder.scan jobs from Redis.
 * Auto-schedule is intentionally disabled (LINE 200-msg/month free tier would burn
 * quickly with periodic scans); reminders fire only via the manual trigger endpoint.
 */
export async function clearReminderSchedule(): Promise<void> {
  const existing = await reminderQueue.getRepeatableJobs();
  for (const j of existing) {
    if (j.name === "scan") {
      await reminderQueue.removeRepeatableByKey(j.key);
    }
  }
}

/** Enqueue a one-shot reminder.scan job (used by the manual trigger endpoint). */
export async function triggerReminderScanNow(): Promise<string> {
  const job = await reminderQueue.add("scan", { triggeredAt: new Date().toISOString() });
  return job.id ?? "";
}
