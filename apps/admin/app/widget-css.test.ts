import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appDirectory = path.dirname(fileURLToPath(import.meta.url));
const admin = path.dirname(appDirectory);
const repository = path.resolve(admin, "../..");

// What a widget frame's page renders: the widget's layout and page, and the error pages every page has.
const ENTRIES = ["app/(app)/layout.tsx", "app/(app)/embed/[key]/page.tsx", "app/error.tsx", "app/global-error.tsx"].map((file) => path.join(admin, file));
// The one workspace package that draws inside the frames.
const DRAWING_PACKAGES: Record<string, string> = { "@lobbystack/web-voice": path.join(repository, "packages/web-voice/src/index.ts") };

function existingFile(base: string): string | null {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function resolveImport(specifier: string, from: string): string | null {
  if (specifier.startsWith("@/")) return existingFile(path.join(admin, "src", specifier.slice(2)));
  if (specifier.startsWith(".")) return existingFile(path.resolve(path.dirname(from), specifier));
  return DRAWING_PACKAGES[specifier] ?? null;
}

/** Every file of the admin and of the drawing packages that the frames' pages reach, type-only imports aside. */
function reachedFiles(): string[] {
  const seen = new Set<string>();
  const queue = [...ENTRIES];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(file, "utf8");
    const specifiers = [
      ...Array.from(source.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?!type\s)(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g), (match) => match[1]!),
      ...Array.from(source.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g), (match) => match[1]!),
    ];
    for (const specifier of specifiers) {
      const resolved = resolveImport(specifier, file);
      if (resolved) queue.push(resolved);
    }
  }
  return [...seen];
}

/** The files and folders the widget's stylesheet takes its classes from. */
function stylesheetSources(): string[] {
  const stylesheet = readFileSync(path.join(appDirectory, "widget.css"), "utf8");
  return Array.from(stylesheet.matchAll(/@source\s+"([^"]+)"/g), (match) => path.resolve(appDirectory, match[1]!));
}

describe("the website widget's stylesheet", () => {
  // The frames take only the classes the widget uses, about 8 KB compressed
  // instead of the dashboard's 31 KB, which a phone downloads before it can
  // draw the Talk button. A file the frames draw with but the stylesheet
  // doesn't read would show up unstyled.
  it("reads every file the widget's frames draw with", () => {
    const sources = stylesheetSources();
    // A class in HTML the code writes, such as a link's screen reader note (widget-markdown.ts), counts too.
    const drawing = reachedFiles().filter((file) => /className\s*[=:]|class="|cva\(/.test(readFileSync(file, "utf8")));
    expect(drawing.length).toBeGreaterThan(5);
    const unread = drawing.filter((file) => !sources.some((source) => file === source || file.startsWith(`${source}${path.sep}`)));
    expect(unread.map((file) => path.relative(repository, file))).toEqual([]);
  });

  it("is the one the widget's layout loads, and only reads what it names", () => {
    const layout = readFileSync(path.join(admin, "app/(app)/layout.tsx"), "utf8");
    expect(layout).toContain('import "../widget.css";');
    expect(layout).not.toContain("globals.css");
    expect(readFileSync(path.join(appDirectory, "widget.css"), "utf8")).toContain('@import "tailwindcss" source(none);');
  });
});
