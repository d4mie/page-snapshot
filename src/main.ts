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

const samples = Array.from(document.querySelectorAll<HTMLButtonElement>(".example"));
const sampleTrack = document.querySelector<HTMLElement>(".sample-track")!;
const sampleIndicator = document.querySelector<HTMLElement>(".sample-indicator")!;
const submitFace = submit.querySelector<HTMLElement>(".submit-face")!;
const submitInner = submit.querySelector<HTMLElement>(".submit-inner")!;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let activeSample: HTMLButtonElement | null = null;

samples.forEach((button) => {
  button.addEventListener("click", () => {
    selectSample(button, true);
    input.value = button.dataset.url ?? "";
    void check(input.value);
  });
});

// If the typed URL no longer matches the highlighted sample, drop the highlight.
input.addEventListener("input", () => {
  if (activeSample && input.value.trim() !== activeSample.dataset.url) selectSample(null, true);
});

window.addEventListener("resize", () => {
  if (activeSample) selectSample(activeSample, false);
});

function selectSample(button: HTMLButtonElement | null, animate: boolean) {
  samples.forEach((sample) => sample.classList.toggle("is-active", sample === button));

  if (!button) {
    activeSample = null;
    sampleIndicator.classList.remove("is-visible");
    return;
  }

  const previous = activeSample;
  const left = button.offsetLeft;
  const right = sampleTrack.clientWidth - (button.offsetLeft + button.offsetWidth);

  // Jump straight into place when nothing was selected before, on resize, or when motion is reduced.
  if (!animate || !previous || previous === button || reducedMotion.matches) {
    sampleIndicator.classList.add("no-motion");
  } else {
    sampleIndicator.classList.remove("no-motion");
    const goingRight = left > previous.offsetLeft;
    sampleIndicator.classList.toggle("to-right", goingRight);
    sampleIndicator.classList.toggle("to-left", !goingRight);
  }

  sampleIndicator.style.left = left + "px";
  sampleIndicator.style.right = right + "px";
  sampleIndicator.classList.add("is-visible");
  activeSample = button;
}

// Magnetic button: the pill leans toward the pointer, and the label leans a little further.
const MAX_PULL = 5;
const MAX_LABEL_PULL = 8;

function lean(value: number, max: number) {
  return Math.max(-max, Math.min(max, value));
}

submit.addEventListener("pointermove", (event) => {
  if (event.pointerType !== "mouse" || reducedMotion.matches) return;
  if (submit.classList.contains("is-busy")) return;

  const box = submit.getBoundingClientRect();
  const dx = (event.clientX - (box.left + box.width / 2)) / (box.width / 2);
  const dy = (event.clientY - (box.top + box.height / 2)) / (box.height / 2);

  submit.classList.add("is-leaning");
  submit.style.setProperty("--mx", lean(dx * MAX_PULL, MAX_PULL).toFixed(2) + "px");
  submit.style.setProperty("--my", lean(dy * MAX_PULL, MAX_PULL).toFixed(2) + "px");
  submitInner.style.setProperty("--lx", lean(dx * MAX_LABEL_PULL, MAX_LABEL_PULL).toFixed(2) + "px");
  submitInner.style.setProperty("--ly", lean(dy * MAX_LABEL_PULL, MAX_LABEL_PULL).toFixed(2) + "px");
});

submit.addEventListener("pointerleave", restButton);

function restButton() {
  submit.classList.remove("is-leaning");
  submit.style.setProperty("--mx", "0px");
  submit.style.setProperty("--my", "0px");
  submitInner.style.setProperty("--lx", "0px");
  submitInner.style.setProperty("--ly", "0px");
}

async function check(raw: string) {
  const url = raw.trim();
  if (activeSample && url !== activeSample.dataset.url) selectSample(null, true);
  if (!url) {
    showError("Input box empty, please enter a URL then click check.");
    input.focus();
    return;
  }

  // If someone submits twice quickly, only the latest answer should show.
  currentRequest?.abort();
  const request = new AbortController();
  currentRequest = request;

  setBusy(true);
  showChecking();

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
  if (busy) restButton();
  submit.disabled = busy;
  submit.classList.toggle("is-busy", busy);
  submitFace.setAttribute("aria-hidden", busy ? "true" : "false");
  form.setAttribute("aria-busy", busy ? "true" : "false");
}

// The loading view and the result share the same card shells, so the skeleton can
// fade straight into the real content instead of being swapped out.
function buildShell(): HTMLElement {
  const source = el("div", { class: "source" }, [
    el("div", { class: "source-skeleton skel" }, [
      el("span", { class: "sk sk-url" }),
      el("span", { class: "sk sk-meta" }),
    ]),
    el("div", { class: "source-real real" }),
  ]);

  const card = (kind: "text" | "number") =>
    el("article", { class: "card" }, [
      el("div", { class: "card-skeleton skel" }, [
        el("div", { class: "card-head" }, [
          el("span", { class: "sk sk-label" }),
          el("span", { class: "sk sk-badge" }),
        ]),
        kind === "text"
          ? el("div", {}, [el("div", { class: "sk sk-line" }), el("div", { class: "sk sk-line short" })])
          : el("div", { class: "sk sk-num" }),
      ]),
      el("div", { class: "card-real real" }),
    ]);

  const grid = el("div", { class: "grid" }, [card("text"), card("text"), card("number"), card("number")]);
  return el("div", { class: "snapshot" }, [
    el("span", { class: "sr-only snapshot-status" }),
    source,
    grid,
  ]);
}

function showChecking() {
  let shell = output.querySelector<HTMLElement>(".snapshot");
  if (!shell) {
    shell = buildShell();
    output.replaceChildren(shell);
  }
  shell.classList.remove("is-ready", "is-error");
  shell.classList.add("is-loading");
  shell.setAttribute("aria-busy", "true");
  shell.querySelector(".snapshot-status")!.textContent = "Checking the page…";
}

function showError(message: string) {
  const icon = svg(
    "0 0 20 20",
    [
      ["circle", { cx: "10", cy: "10", r: "7.25" }],
      ["path", { d: "M10 6.5v4.25" }],
      ["path", { d: "M10 13.5h.01" }],
    ],
    "error-icon",
  );
  output.replaceChildren(el("div", { class: "error", role: "alert" }, [icon, el("p", {}, [message])]));
}

function showResult(page: PageResult) {
  const moved = page.finalUrl !== page.requestedUrl;

  const link = el(
    "a",
    { class: "source-link", href: page.finalUrl, target: "_blank", rel: "noopener noreferrer", title: page.finalUrl },
    [
      el("span", { class: "source-url" }, [prettyUrl(page.finalUrl)]),
      svg("0 0 16 16", [["path", { d: "M6 3.5h6.5V10M12.5 3.5 4 12" }]], "source-ext"),
      el("span", { class: "sr-only" }, [" (opens in a new tab)"]),
    ],
  );

  const ok = page.httpStatus >= 200 && page.httpStatus < 300;
  const meta = el("div", { class: "source-meta" }, [
    ...(moved ? [el("span", { class: "redirected" }, ["Redirected"])] : []),
    el("span", { class: ok ? "status-pill ok" : "status-pill warn" }, [
      el("span", { class: "dot" }),
      String(page.httpStatus),
    ]),
    el("span", { class: "source-time" }, [`${page.fetchMs.toLocaleString("en")} ms`]),
  ]);

  const source = el("div", { class: "source" }, [link, meta]);

  const grid = el("div", { class: "grid" }, [
    textCard("Title", page.title, page.titleLength, titleHint(page.title)),
    textCard("Meta description", page.metaDescription, page.metaDescriptionLength, descriptionHint(page.metaDescription)),
    h1Card(page),
    wordCard(page.wordCount),
  ]);

  let shell = output.querySelector<HTMLElement>(".snapshot");
  if (!shell) {
    shell = buildShell();
    output.replaceChildren(shell);
  }

  shell.querySelector(".source-real")!.replaceChildren(...Array.from(source.childNodes));
  const slots = shell.querySelectorAll<HTMLElement>(".card-real");
  Array.from(grid.children).forEach((card, i) => {
    slots[i].replaceChildren(...Array.from(card.childNodes));
  });

  shell.classList.remove("is-loading", "is-error");
  shell.classList.add("is-ready");
  shell.removeAttribute("aria-busy");
  shell.querySelector(".snapshot-status")!.textContent = "";
}

function prettyUrl(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function cardHead(label: string, meta: HTMLElement[] = []) {
  return el("div", { class: "card-head" }, [
    el("h2", {}, [label]),
    ...(meta.length ? [el("div", { class: "card-meta" }, meta)] : []),
  ]);
}

function textCard(label: string, value: string | null, length: number, hint: Hint) {
  const meta = value
    ? [el("span", { class: "badge" }, [`${length} chars`]), tag(hint)]
    : [tag(hint)];
  return el("article", { class: "card" }, [
    cardHead(label, meta),
    el("p", { class: value ? "value" : "value missing" }, [value ?? "Missing"]),
  ]);
}

function h1Card(page: PageResult) {
  const body: HTMLElement[] = [
    el("p", { class: "metric" }, [
      el("span", { class: "big-number" }, [String(page.h1Count)]),
      el("span", { class: "unit" }, [page.h1Count === 1 ? "heading" : "headings"]),
    ]),
  ];

  if (page.h1Count) {
    body.push(
      el(
        "ul",
        { class: "h1-list" },
        page.h1s.map((text) => el("li", { class: text ? "" : "empty" }, [text || "(empty H1)"])),
      ),
    );
  } else {
    body.push(el("p", { class: "none" }, ["None found"]));
  }

  return el("article", { class: "card" }, [cardHead("H1 headings", [tag(h1Hint(page.h1Count))]), ...body]);
}

function wordCard(count: number) {
  return el("article", { class: "card" }, [
    cardHead("Word count"),
    el("p", { class: "metric" }, [
      el("span", { class: "big-number" }, [count.toLocaleString("en")]),
      el("span", { class: "unit" }, [count === 1 ? "word" : "words"]),
    ]),
  ]);
}

function tag(hint: Hint) {
  return el("span", { class: `tag ${hint.tone}`, title: hint.title }, [
    el("span", { class: "dot" }),
    hint.label,
  ]);
}

type Child = Node | string;

function el(tagName: string, attrs: Record<string, string> = {}, children: Child[] = []): HTMLElement {
  const node = document.createElement(tagName);
  for (const [key, value] of Object.entries(attrs)) {
    if (value) node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}

function svg(viewBox: string, shapes: [string, Record<string, string>][], className: string): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const node = document.createElementNS(ns, "svg");
  node.setAttribute("viewBox", viewBox);
  node.setAttribute("width", "16");
  node.setAttribute("height", "16");
  node.setAttribute("fill", "none");
  node.setAttribute("stroke", "currentColor");
  node.setAttribute("stroke-width", "1.5");
  node.setAttribute("stroke-linecap", "round");
  node.setAttribute("stroke-linejoin", "round");
  node.setAttribute("aria-hidden", "true");
  node.setAttribute("class", className);
  for (const [name, attrs] of shapes) {
    const shape = document.createElementNS(ns, name);
    for (const [k, v] of Object.entries(attrs)) shape.setAttribute(k, v);
    node.append(shape);
  }
  return node;
}
