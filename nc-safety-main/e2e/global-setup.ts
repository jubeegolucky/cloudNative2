import { execSync } from "node:child_process";

/**
 * Runs once before the E2E suite. Re-seeds the DB so prior unit/integration
 * runs don't leave reports that break "fresh employee" assumptions.
 */
export default async function globalSetup() {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- test harness, controlled cmd
  execSync("npm run db:seed", { stdio: "inherit" });
}
