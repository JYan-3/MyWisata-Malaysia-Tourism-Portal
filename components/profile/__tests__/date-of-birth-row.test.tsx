import React, { act } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { findOne, installTestDom, TestEvent, type TestDocument, type TestElement, type TestNode } from "@/components/shared/__tests__/render-test-dom";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), saved: vi.fn(), getUser: vi.fn() }));
const t = (key: string) => key;
const i18n = { resolvedLanguage: "en" };
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t, i18n }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getUser: mocks.getUser } }) }));

const details = { legalName: "Aina binti Rahman", dateOfBirth: "1994-05-14", gender: "female", nationalityCode: "MY", emergencyContact: { name: "Siti", relationship: null, phone: "+60123456789" } };

describe("date of birth row", () => {
  let doc: TestDocument;
  let container: TestElement;
  let root: ReturnType<typeof import("react-dom/client").createRoot>;
  let createRoot: typeof import("react-dom/client").createRoot;
  let Row: typeof import("../date-of-birth-row").DateOfBirthRow;

  beforeAll(async () => {
    doc = installTestDom();
    ({ createRoot } = await import("react-dom/client"));
    ({ DateOfBirthRow: Row } = await import("../date-of-birth-row"));
  });
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    vi.stubGlobal("fetch", mocks.fetch);
    container = doc.createElement("div");
    doc.body.appendChild(container as unknown as TestNode);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    doc.body.removeChild(container as unknown as TestNode);
    vi.unstubAllGlobals();
  });
  async function settle() { for (let i = 0; i < 8; i += 1) await act(async () => { await Promise.resolve(); }); }
  async function open(label: string) {
    root = createRoot(container as unknown as Element);
    await act(async () => { root.render(<Row version={0} onSaved={mocks.saved} />); });
    await settle();
    await act(async () => { findOne(container, (el) => el.tagName === "BUTTON" && Boolean(el.textContent?.startsWith(label))).dispatchEvent(new TestEvent("click", { bubbles: true })); });
    await settle();
  }
  const input = () => findOne(container, (el) => el.tagName === "INPUT") as TestElement & { value: string };
  async function submit(value?: string) {
    if (value !== undefined) await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input()), "value")?.set?.call(input(), value);
      input().dispatchEvent(new TestEvent("input", { bubbles: true }));
    });
    await act(async () => { findOne(container, (el) => el.tagName === "FORM").dispatchEvent(new TestEvent("submit", { bubbles: true })); });
    await settle();
  }
  const writes = () => mocks.fetch.mock.calls.filter(([, init]) => init?.method === "PUT");

  it("sends the other stored details back unchanged", async () => {
    mocks.fetch.mockImplementation(async () => Response.json({ data: details }));
    await open("ui.profileSections.change");
    await submit("1994-05-15");
    expect(JSON.parse(writes()[0][1].body)).toEqual({ ...details, dateOfBirth: "1994-05-15" });
    expect(mocks.saved).toHaveBeenCalledTimes(1);
  });

  it("writes nothing when the other details cannot be read just before saving", async () => {
    mocks.fetch.mockImplementationOnce(async () => Response.json({ data: details }));
    mocks.fetch.mockImplementation(async () => new Response(null, { status: 503 }));
    await open("ui.profileSections.change");
    await submit("1994-05-15");
    expect(writes()).toHaveLength(0);
    expect(mocks.saved).not.toHaveBeenCalled();
    expect(container.textContent).toContain("ui.travelDetails.");
  });

  it("offers the date given at sign-up and refuses an empty one", async () => {
    mocks.fetch.mockImplementation(async () => Response.json({ data: { ...details, dateOfBirth: null } }));
    mocks.getUser.mockResolvedValue({ data: { user: { user_metadata: { date_of_birth: "1990-01-02" } } } });
    await open("ui.profileSections.add");
    expect(input().value).toBe("1990-01-02");
    await submit("");
    expect(container.textContent).toContain("ui.profileWizard.dateOfBirthRequired");
    expect(writes()).toHaveLength(0);
  });
});
