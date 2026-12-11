import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The contrast guard the theme.css header asks for ("nothing enforces these numbers
 * automatically"): every text token must clear WCAG AA (4.5:1) on the surfaces it sits on,
 * in both themes. Method mirrors the documented measurement — oklch to sRGB with chroma
 * clipping, hover/active surfaces composited over --bg at their real alpha (linear space),
 * syntax tokens on plain surfaces only.
 */

type Rgb = [number, number, number];

function themeCss(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, "src", "theme.css")) && dirname(dir) !== dir) {
    dir = dirname(dir);
  }
  return readFileSync(join(dir, "src", "theme.css"), "utf8");
}

function tokenBlock(css: string, selector: RegExp): Map<string, string> {
  const match = selector.exec(css);
  assert.ok(match?.[1], `theme block ${selector} not found`);
  const out = new Map<string, string>();
  for (const line of match[1].split("\n")) {
    const property = /^\s*(--[\w-]+):\s*([^;]+);/.exec(line);
    if (property) {
      out.set(property[1] as string, (property[2] as string).trim());
    }
  }
  return out;
}

function parseOklch(value: string): { rgb: Rgb; alpha: number } {
  const match = /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/.exec(value);
  assert.ok(match, `not an oklch token: ${value}`);
  const l = Number(match[1]);
  const c = Number(match[2]);
  const h = (Number(match[3]) * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const [linearL, linearM, linearS] = [l_ ** 3, m_ ** 3, s_ ** 3];
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return {
    rgb: [
      clamp(4.0767416621 * linearL - 3.3077115913 * linearM + 0.2309699292 * linearS),
      clamp(-1.2684380046 * linearL + 2.6097574011 * linearM - 0.3413193965 * linearS),
      clamp(-0.0041960863 * linearL - 0.7034186147 * linearM + 1.707614701 * linearS),
    ],
    alpha: match[4] === undefined ? 1 : Number(match[4]),
  };
}

function resolve(tokens: Map<string, string>, name: string): string {
  const seen = new Set<string>();
  let value = tokens.get(name);
  assert.ok(value, `theme token ${name} missing`);
  while (value.startsWith("var(") && !seen.has(value)) {
    seen.add(value);
    const target = /var\((--[\w-]+)\)/.exec(value)?.[1] as string;
    value = tokens.get(target) ?? "";
    assert.ok(value, `theme token ${target} (via ${name}) missing`);
  }
  return value;
}

function color(tokens: Map<string, string>, name: string): { rgb: Rgb; alpha: number } {
  return parseOklch(resolve(tokens, name));
}

function luminance(rgb: Rgb): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = luminance(a) >= luminance(b) ? [luminance(a), luminance(b)] : [luminance(b), luminance(a)];
  return (hi + 0.05) / (lo + 0.05);
}

function over(tokens: Map<string, string>, overlayName: string, underName: string): Rgb {
  const overlay = color(tokens, overlayName);
  const under = color(tokens, underName).rgb;
  return overlay.rgb.map((channel, i) => channel * overlay.alpha + under[i] * (1 - overlay.alpha)) as Rgb;
}

const TEXT_TOKENS = ["--fg", "--fg-muted", "--fg-subtle", "--accent-text", "--warn-text", "--danger-text", "--ok-text"];
const PLAIN_SURFACES = ["--bg", "--bg-sidebar", "--bg-raised", "--bg-sunken"];

describe("theme contrast guard", () => {
  const css = themeCss();
  const themes: Record<string, Map<string, string>> = {
    light: tokenBlock(css, /:root\s*\{([\s\S]*?)\n\}/),
    dark: tokenBlock(css, /:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/),
  };

  for (const [theme, tokens] of Object.entries(themes)) {
    it(`${theme}: text tokens clear AA on every surface they sit on`, () => {
      for (const token of TEXT_TOKENS) {
        const fg = color(tokens, token).rgb;
        const surfaces: Rgb[] = [
          ...PLAIN_SURFACES.map((surface) => color(tokens, surface).rgb),
          over(tokens, "--bg-hover", "--bg"),
          over(tokens, "--bg-active", "--bg"),
        ];
        for (const surface of surfaces) {
          assert.ok(ratio(fg, surface) >= 4.5, `${token} on a ${theme} surface is ${ratio(fg, surface).toFixed(2)}:1`);
        }
      }
    });

    it(`${theme}: syntax comment and inverse/accent pairs clear AA`, () => {
      const comment = color(tokens, "--sh-comment").rgb;
      for (const surface of PLAIN_SURFACES) {
        assert.ok(ratio(comment, color(tokens, surface).rgb) >= 4.5, `--sh-comment on ${surface} (${theme})`);
      }
      assert.ok(
        ratio(color(tokens, "--fg-inverse").rgb, color(tokens, "--bg-inverse").rgb) >= 4.5,
        `--fg-inverse on --bg-inverse (${theme})`,
      );
      for (const accent of ["--accent", "--accent-hover"]) {
        assert.ok(ratio(color(tokens, "--accent-fg").rgb, color(tokens, accent).rgb) >= 4.5, `--accent-fg on ${accent} (${theme})`);
      }
    });
  }
});
