import { describe, expect, it } from "vitest";
import { summarizeHtml, countWords } from "../netlify/functions/lib/parser";

describe("summarizeHtml", () => {
  it("reads the title and collapses whitespace", () => {
    const page = summarizeHtml("<html><head><title>\n  SEOGidi  \n  AI SEO </title></head><body></body></html>");
    expect(page.title).toBe("SEOGidi AI SEO");
    expect(page.titleLength).toBe(14);
  });

  it("returns null when there is no title", () => {
    const page = summarizeHtml("<html><body><p>Hello</p></body></html>");
    expect(page.title).toBeNull();
    expect(page.titleLength).toBe(0);
  });

  it("reads the meta description whatever the case of name", () => {
    const page = summarizeHtml('<head><meta name="Description" content="  Grow   traffic "></head>');
    expect(page.metaDescription).toBe("Grow traffic");
    expect(page.metaDescriptionLength).toBe(12);
  });

  it("does not fall back to og:description when meta description is missing", () => {
    const page = summarizeHtml('<head><meta property="og:description" content="Social text"></head>');
    expect(page.metaDescription).toBeNull();
  });

  it("treats an empty meta description as missing", () => {
    const page = summarizeHtml('<head><meta name="description" content="   "></head>');
    expect(page.metaDescription).toBeNull();
  });

  it("counts h1 elements and lists their text", () => {
    const page = summarizeHtml("<body><h1>Main <em>heading</em></h1><h2>Sub</h2><h1>Second</h1><h1></h1></body>");
    expect(page.h1Count).toBe(3);
    expect(page.h1s).toEqual(["Main heading", "Second", ""]);
  });

  it("counts visible body words only", () => {
    const html = `<html><head><title>Not counted here</title><style>.x { color: red }</style></head>
      <body>
        <script>var words = "one two three four five";</script>
        <noscript>enable javascript please now</noscript>
        <template><p>template words here</p></template>
        <svg><text>svg label</text></svg>
        <h1>Hello world</h1>
        <p>This is a page.</p>
      </body></html>`;
    expect(summarizeHtml(html).wordCount).toBe(6);
  });

  it("keeps words apart across block elements", () => {
    expect(summarizeHtml("<body><p>one</p><p>two</p><div>three<br>four</div></body>").wordCount).toBe(4);
  });

  it("handles fragments without a body", () => {
    expect(summarizeHtml("<h1>Hi</h1><p>there friend</p>").wordCount).toBe(3);
  });

  it("decodes entities before counting", () => {
    const page = summarizeHtml("<head><title>Fish &amp; Chips</title></head><body><p>Tom &amp; Jerry</p></body>");
    expect(page.title).toBe("Fish & Chips");
    expect(page.wordCount).toBe(2);
  });
});

describe("countWords", () => {
  it("ignores punctuation-only tokens", () => {
    expect(countWords("Home | About • Contact -")).toBe(3);
  });

  it("counts accented and non-latin words", () => {
    expect(countWords("café naïve 日本語")).toBe(3);
  });

  it("returns zero for blank text", () => {
    expect(countWords("   \n ")).toBe(0);
  });
});
