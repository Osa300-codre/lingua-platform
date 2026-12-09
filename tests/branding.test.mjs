import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const experience = readFileSync(new URL("../src/app/experience.css", import.meta.url), "utf8");
const tokens = Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*(#[\da-f]{6})\b/gi)].map(match => [match[1], match[2]]));

function luminance(hex) {
  const values = hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}
function contrast(foreground, background) {
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("pink theme retains accessible text on white and blush surfaces", () => {
  for (const ink of ["--ink", "--muted", "--primary", "--primary-muted"]) {
    for (const surface of ["--surface", "--paper", "--soft", "--hero", "--hero-secondary", "--primary-soft"]) {
      const ratio = contrast(tokens[ink], tokens[surface]);
      assert.ok(ratio >= 4.5, `${ink} on ${surface}: ${ratio.toFixed(2)}:1 is below WCAG AA`);
    }
  }
  for (const primary of ["--primary", "--primary-dark"]) {
    assert.ok(contrast("#ffffff", tokens[primary]) >= 4.5, `White action labels on ${primary}`);
  }
});

test("input boundaries, keyboard focus and progress fills remain distinguishable", () => {
  assert.ok(contrast(tokens["--input-line"], "#ffffff") >= 3, "Input boundary contrast");
  for (const surface of ["--surface", "--paper", "--hero", "--primary-soft"]) {
    assert.ok(contrast(tokens["--focus"], tokens[surface]) >= 3, `Focus on ${surface}`);
  }
  assert.ok(contrast(tokens["--primary"], tokens["--primary-soft-strong"]) >= 3, "Progress fill versus track");
});

test("styles reference defined theme tokens and preserve hosting clearance", () => {
  const all = css + experience;
  const declared = new Set([...all.matchAll(/(--[\w-]+)\s*:/g)].map(match => match[1]));
  for (const match of all.matchAll(/var\((--[\w-]+)/g)) assert.ok(declared.has(match[1]), `Undefined ${match[1]}`);
  assert.match(css, /--hosting-badge-clearance:\s*80px/);
  assert.match(css, /height: calc\(100dvh - var\(--hosting-badge-clearance\)\)/);
  assert.match(experience, /padding-bottom: calc\(var\(--hosting-badge-clearance\) \+ 70px/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /forced-colors/);
});
