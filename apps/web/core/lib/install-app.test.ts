// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { afterEach, describe, expect, it, vi } from "vitest";
import { howToInstall, watchInstallOffer } from "./install-app";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";

const browser = (userAgent: string, installed = false) => {
  const page = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: installed }) });
  vi.stubGlobal("window", page);
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints: 0 });
  return page;
};

describe("installing the app", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says where Safari keeps it, and nothing where it can't be installed", () => {
    browser(IPHONE);
    expect(howToInstall()).toContain("Add to Home Screen");
    browser(`${MAC} Version/18.1 Safari/605.1.15`);
    expect(howToInstall()).toContain("Add to Dock");
    browser(`${MAC} Version/16.6 Safari/605.1.15`);
    expect(howToInstall()).toBeNull();
    browser(CHROME);
    expect(howToInstall()).toBeNull();
    browser(IPHONE, true);
    expect(howToInstall()).toBeNull();
  });

  it("uses the browser's offer once, and drops it when the app is installed", () => {
    const page = browser(CHROME);
    watchInstallOffer();
    const prompt = vi.fn(async () => undefined);
    const offer = () => page.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt }));

    offer();
    const install = howToInstall();
    expect(install).toBeTypeOf("function");
    (install as () => void)();
    expect(prompt).toHaveBeenCalledOnce();
    expect(howToInstall()).toBeNull();

    offer();
    page.dispatchEvent(new Event("appinstalled"));
    expect(howToInstall()).toBeNull();
  });
});
