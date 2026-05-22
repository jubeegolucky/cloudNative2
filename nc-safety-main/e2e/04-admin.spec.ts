import { test, expect } from "@playwright/test";
import { login, logout } from "./helpers";

test.describe("Admin event management", () => {
  test.beforeEach(async ({ page }) => {
    await logout(page);
  });

  test("admin sees create / events / employees nav only", async ({ page }) => {
    await login(page, "admin@demo.local");
    await expect(
      page.getByRole("button", { name: /進行中的事件|Active events|発生中の災害/i }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /儀表板|Dashboard|ダッシュボード/i })).toHaveCount(
      0,
    );
    await expect(
      page.locator("nav").getByRole("button", { name: /建立事件|Create event|災害を登録/i }),
    ).toBeVisible();
    await expect(
      page.locator("nav").getByRole("button", { name: /事件管理|Event management|イベント管理/i }),
    ).toBeVisible();
    await expect(
      page
        .locator("nav")
        .getByRole("button", { name: /員工管理|Employee management|従業員管理/i }),
    ).toBeVisible();
  });

  test("admin can create an event and it shows in open list", async ({ page }) => {
    await login(page, "admin@demo.local");
    await page
      .locator("nav")
      .getByRole("button", { name: /建立事件|Create event|災害を登録|创建事件/i })
      .click();

    const title = `E2E ${Date.now()}`;
    await page.locator("input.full").fill(title);
    await page.locator("button.btn-primary.full").click();

    await page
      .locator("nav")
      .getByRole("button", { name: /事件管理|Event management|イベント管理/i })
      .click();
    await expect(page.getByText(title, { exact: false })).toBeVisible({ timeout: 5000 });
  });
});

test.describe("i18n switching", () => {
  test.beforeEach(async ({ page }) => {
    await logout(page);
  });

  test("switches login page to English and back", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "English" }).click();
    // The submit button is the canonical unique Sign in element
    await expect(page.locator("button.btn-primary")).toHaveText(/Sign in/i);

    await page.getByRole("button", { name: "日本語" }).click();
    await expect(page.locator("button.btn-primary")).toHaveText(/ログイン/);
  });
});
