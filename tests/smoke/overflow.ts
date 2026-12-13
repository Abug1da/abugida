import { expect, type Page } from "@playwright/test";

const RESPONSIVE_VIEWPORTS = [
  { width: 375, height: 667 },
  { width: 768, height: 1024 },
] as const;

export async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  await page.evaluate(async () => {
    if (document.fonts) await document.fonts.ready;
  });

  const original = page.viewportSize();
  try {
    for (const viewport of RESPONSIVE_VIEWPORTS) {
      await page.setViewportSize(viewport);
      const { docScrollWidth, bodyScrollWidth, clientWidth } = await page.evaluate(() => ({
        docScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      const maxScrollWidth = Math.max(docScrollWidth, bodyScrollWidth);
      expect(
        maxScrollWidth,
        `${label} overflowed horizontally at ${viewport.width}px (${maxScrollWidth} > ${clientWidth})`,
      ).toBeLessThanOrEqual(clientWidth);
    }
  } finally {
    if (original) {
      await page.setViewportSize(original);
    }
  }
}
