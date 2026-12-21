import { titleHint, descriptionHint, h1Hint, type Hint } from "./hints";

interface PageResult {
  requestedUrl: string;
  finalUrl: string;
  httpStatus: number;
  fetchMs: number;
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  metaDescriptionLength: number;
  h1Count: number;
  h1s: string[];
  wordCount: number;
}

interface ErrorBody {
  error?: { code: string; message: string };
}

const form = document.querySelector<HTMLFormElement>("#form")!;
const input = document.querySelector<HTMLInputElement>("#url")!;
const submit = document.querySelector<HTMLButtonElement>("#submit")!;
const output = document.querySelector<HTMLElement>("#output")!;

let currentRequest: AbortController | null = null;

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void check(input.value);
});

document.querySelectorAll<HTMLButtonElement>(".example").forEach((button) => {
  button.addEventListener("click", () => {
    input.value = button.dataset.url ?? "";
    void check(input.value);
  });
});

async function check(raw: string) {
  const url = raw.trim();
  if (!url) {
    showError("Please enter a URL to check.");
    input.focus();
    return;
  }

  // If someone submits twice quickly, only the latest answer should show.
  currentRequest?.abort();
  const request = new AbortController();
  currentRequest = request;

  setBusy(true);
  showChecking(url);

  try {
    const response = await fetch("/api/inspect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
      signal: request.signal,
    });

    const body = (await response.json().catch(() => ({}))) as PageResult & ErrorBody;

    if (!response.ok) {
      showError(body.error?.message ?? "Something went wrong while checking that page. Try again.");
      return;
    }
    showResult(body);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return;
    showError("Couldn't reach the checker. Check your connection and try again.");
  } finally {
    if (currentRequest === request) setBusy(false);
  }
}

function setBusy(busy: boolean) {
  submit.disabled = busy;
  submit.textContent = busy ? "Checking…" : "Check page";
}

function showChecking(url: string) {
  output.replaceChildren(el("div", { class: "status" }, [el("span", { class: "spinner" }), `Checking ${url}…`]));
}

function showError(message: string) {
  output.replaceChildren(
    el("div", { class: "error", role: "alert" }, [el("strong", {}, ["Couldn't check that page"]), el("p", {}, [message])]),
  );
}

function showResult(page: PageResult) {
  const moved = page.finalUrl !== page.requestedUrl;
  const head = el("div", { class: "result-head" }, [
    el("a", { href: page.finalUrl, target: "_blank", rel: "noopener noreferrer" }, [page.finalUrl]),
    el("span", {}, [
      `HTTP ${page.httpStatus} · ${page.fetchMs} ms` + (moved ? " · redirected" : ""),
    ]),
  ]);

  const grid = el("div", { class: "grid" }, [
    textCard("Title", page.title, "No title found", page.titleLength, titleHint(page.title), true),
    textCard(
      "Meta description",
      page.metaDescription,
      "No meta description found",
      page.metaDescriptionLength,
      descriptionHint(page.metaDescription),
      true,
    ),
    h1Card(page),
    numberCard("Word count", page.wordCount, "visible words on the page"),
  ]);

  output.replaceChildren(head, grid);
}

function textCard(
  label: string,
  value: string | null,
  missingText: string,
  length: number,
  hint: Hint,
  wide: boolean,
) {
  return el("article", { class: wide ? "card wide" : "card" }, [
    el("h2", {}, [label]),
    el("p", { class: value ? "value" : "value missing" }, [value ?? missingText]),
    el("div", { class: "card-foot" }, [
      ...(value ? [el("span", { class: "count" }, [`${length} characters`])] : []),
      pill(hint),
    ]),
  ]);
}

function h1Card(page: PageResult) {
  const list = el(
    "ol",
    { class: "h1-list" },
    page.h1s.map((text) => el("li", { class: text ? "" : "empty" }, [text || "(empty H1)"])),
  );
  return el("article", { class: "card" }, [
    el("h2", {}, ["H1 headings"]),
    el("p", { class: "big-number" }, [String(page.h1Count)]),
    el("div", { class: "card-foot" }, [pill(h1Hint(page.h1Count))]),
    ...(page.h1Count ? [list] : []),
  ]);
}

function numberCard(label: string, value: number, note: string) {
  return el("article", { class: "card" }, [
    el("h2", {}, [label]),
    el("p", { class: "big-number" }, [value.toLocaleString("en")]),
    el("div", { class: "card-foot" }, [el("span", { class: "count" }, [note])]),
  ]);
}

function pill(hint: Hint) {
  return el("span", { class: `pill ${hint.tone}` }, [hint.label]);
}

type Child = Node | string;

function el(tag: string, attrs: Record<string, string> = {}, children: Child[] = []): HTMLElement {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value) node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}
