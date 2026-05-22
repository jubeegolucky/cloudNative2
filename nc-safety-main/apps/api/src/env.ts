import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// npm -w @nc/api run dev 的 cwd 在 apps/api，需從 repo 根目錄載入 .env
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../.env"), override: true });

export const env = {
  PORT: Number(process.env.API_PORT ?? 4100),
  JWT_SECRET: process.env.JWT_SECRET ?? "dev-secret-change-me",
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN ?? "1h",
  REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
  CORS_ORIGINS: (process.env.CORS_ORIGINS ?? "http://localhost:5173")
    .split(",")
    .map((s) => s.trim()),
  NODE_ENV: process.env.NODE_ENV ?? "development",
  /** Reminder scan interval. Worker creates NotificationLog rows for unreported employees this often. */
  REMINDER_INTERVAL_MS: Number(process.env.REMINDER_INTERVAL_MS ?? 5 * 60 * 1000),
};
