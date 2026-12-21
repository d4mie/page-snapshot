import * as cheerio from "cheerio";

export interface PageSummary {
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  metaDescriptionLength: number;
  h1Count: number;
  h1s: string[];
  wordCount: number;
}

const NOT_VISIBLE = "script, style, noscript, template, svg, iframe";
const BLOCK_ELEMENTS =
  "br, p, div, li, h1, h2, h3, h4, h5, h6, td, th, tr, section, article, header, footer, nav, blockquote";

export function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function countWords(text: string): number {
  const cleaned = cleanText(text);
  if (!cleaned) return 0;
  // A word needs at least one letter or digit, so a lone "|" or "•" isn't counted.
  return cleaned.split(" ").filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

export function summarizeHtml(html: string): PageSummary {
  const $ = cheerio.load(html);

  const headTitle = $("head title").first();
  const titleEl = headTitle.length ? headTitle : $("title").first();
  const title = titleEl.length ? cleanText(titleEl.text()) : "";

  const metaTags = $("meta").toArray();
  const descriptionTag = metaTags.find((el) => ($(el).attr("name") ?? "").trim().toLowerCase() === "description");
  const description = descriptionTag ? cleanText($(descriptionTag).attr("content") ?? "") : "";

  const h1s = $("h1")
    .map((_, el) => cleanText($(el).text()))
    .get();

  // Word count runs on what's left after the title, meta and H1s are read,
  // so removing head and hidden elements here doesn't affect them.
  const hasBody = $("body").length > 0;
  $("head").remove();
  $(NOT_VISIBLE).remove();
  // Put a space where block elements meet so "<p>one</p><p>two</p>" is two words.
  $(BLOCK_ELEMENTS).each((_, el) => {
    $(el).before(" ");
    $(el).append(" ");
  });
  const visibleText = hasBody ? $("body").text() : $.root().text();

  return {
    title: title || null,
    titleLength: title.length,
    metaDescription: description || null,
    metaDescriptionLength: description ? description.length : 0,
    h1Count: h1s.length,
    h1s,
    wordCount: countWords(visibleText),
  };
}
