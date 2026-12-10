/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import evaluation from "../measure/hobbes/tools/evaluation.py?raw";
import systems from "../measure/hobbes/tools/systems.py?raw";
import { bannedWords } from "../src/banned-words";
import analysisWorkflow from "../src/analysis-workflow.ts?raw";
import auth from "../src/auth.ts?raw";
import email from "../src/email.ts?raw";
import github from "../src/github.ts?raw";
import html from "../src/html.ts?raw";
import index from "../src/index.ts?raw";
import landing from "../src/landing.ts?raw";
import signIn from "../src/sign-in.ts?raw";
import measurer from "../src/measurer.ts?raw";
import siteAgent from "../src/site-agent.ts?raw";
import sites from "../src/sites.ts?raw";

describe("bannedWords", () => {
  it.each([
    ["Your site is Compliant.", "Compliant"],
    ["noncompliant", "compliant"],
    ["_compliant_", "compliant"],
    ["WCAG compliance: pass", "compliance"],
    ["ADA-proof", "ADA-proof"],
    ["ADA‑proof", "ADA‑proof"],
    ["WCAG-certified", "WCAG-certified"],
    ["WCAG 2.2 AA certified", "WCAG 2.2 AA certified"],
    ["WCAG 2.2 Level AA certified", "WCAG 2.2 Level AA certified"],
    ["WCAG 2.2 level AA certification", "WCAG 2.2 level AA certification"],
    ["certified to WCAG 2.2 AA", "certified to WCAG"],
    ["WCAG **certified**", "WCAG **certified"],
    ["lawsuit protection", "lawsuit protection"],
    ["lawsuit\nprotection", "lawsuit\nprotection"],
    ["guaranteed", "guaranteed"],
    ["legally safe", "legally safe"],
  ])("finds the banned word in %j", (text, word) => {
    expect(bannedWords(text)).toEqual([word]);
  });

  it.each(["com\u00adpliant", "com\u200bpliant"])("sees through the invisible character in %j", (text) => {
    expect(bannedWords(text)).toEqual(["compliant"]);
  });

  it("lists every hit in order", () => {
    expect(bannedWords("Guaranteed ADA-proof and compliant")).toEqual(["Guaranteed", "ADA-proof", "compliant"]);
  });

  it.each(["`Guaranteed delivery`", "```html\n<p>ADA compliant</p>\n```", "https://shop.example/pages/ada-compliance"])(
    "doesn't exempt quotes, code, or URLs: %j",
    (text) => {
      expect(bannedWords(text)).toHaveLength(1);
    },
  );

  it.each([
    "12 automated checks passed",
    "20 criteria need manual review",
    "risk signal",
    "no automated failures found",
    "Text/background contrast is below WCAG AA.",
    "security certificate",
  ])("passes %j", (text) => {
    expect(bannedWords(text)).toEqual([]);
  });
});

// Add each new source of user-facing strings here.
describe("text Hobbes shows today", () => {
  it.each(Object.entries({ evaluation, systems, analysisWorkflow, auth, email, github, html, index, landing, measurer, signIn, siteAgent, sites }))("%s has no banned words", (_name, source) => {
    expect(source.length).toBeGreaterThan(0);
    expect(bannedWords(source)).toEqual([]);
  });
});
