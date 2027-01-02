import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StatusTag } from "@/components/customer/status-tag";

const html = (status: string, group?: "ready") => renderToStaticMarkup(createElement(StatusTag, { status, label: "Label", group }));

describe("customer status tag", () => {
  it.each([
    ["PENDING_PAYMENT", "you"],
    ["rejected", "you"],
    ["pending", "wait"],
    ["in_progress", "wait"],
    ["to_collect", "ready"],
    ["upcoming", "ready"],
  ])("draws %s as a tag for the %s group without an icon", (status, group) => {
    expect(html(status)).toContain(`data-status-tag="${group}"`);
    expect(html(status)).not.toContain("<svg");
  });

  it("prints finished states as plain text with an icon", () => {
    expect(html("COMPLETED")).toContain('data-status-tag="done"');
    expect(html("refunded")).toContain('data-status-tag="stop"');
    expect(html("COMPLETED")).toContain("<svg");
    expect(html("refunded")).toContain("<svg");
  });

  it("falls back to plain text for an unknown state and lets the page choose the group", () => {
    expect(html("something_new")).toContain('data-status-tag="done"');
    expect(html("something_new")).not.toContain("<svg");
    expect(html("something_new", "ready")).toContain('data-status-tag="ready"');
  });

  it("always prints the words", () => {
    expect(html("pending")).toContain("Label");
  });
});
