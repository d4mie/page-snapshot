# Page Snapshot

Paste a URL and get back the page's title, meta description, H1 headings and word count. If the URL is bad or the page can't be reached, it tells you why in plain words.

Built for the SEOGidi Senior Full-Stack Engineer assessment.

## Run it locally

```bash
npm install
npm run dev
```

Open the URL Vite prints. The dev server also serves `/api/inspect`, so you don't need the Netlify CLI to try it.

```bash
npm test        # unit tests
npm run build   # typecheck and build to dist/
```

## How it works

The browser sends the URL to a Netlify Function at `/api/inspect`. The function fetches the page and parses it, then sends back JSON. The page itself only handles input and shows the result.

Fetching happens on the server because browsers block cross-site requests to most websites (CORS), and because a server can enforce timeouts and size limits.

```
netlify/functions/inspect.ts     HTTP handler: reads the URL, returns JSON or an error
netlify/functions/lib/url.ts     URL clean-up, scheme check, private-address check
netlify/functions/lib/inspect.ts fetch, redirects, timeout, size and content-type checks
netlify/functions/lib/parser.ts  pulls title, meta description, H1s and word count from HTML
src/main.ts, src/hints.ts        the page and the SEO length hints
```

## Choices I made

- **Add https:// when it's missing.** People paste `seogidi.com`, so that works. `example.com:8080` is treated as a host with a port, not as a scheme.
- **Only http and https.** Anything else (`ftp:`, `file:`, `javascript:`) is refused before any request is made.
- **Block private addresses.** The server fetches whatever URL it's given, so without this someone could use it to reach `localhost`, internal IPs or cloud metadata at `169.254.169.254`. Hostnames are resolved with DNS first, and blocked if any address is private. Redirects are followed by hand (up to 5) so each hop gets the same check.
- **Limits.** The whole check, redirects and download included, has 10 seconds. Pages over 2 MB are refused, both from `Content-Length` and while reading the body.
- **Only HTML.** If the response isn't `text/html` or `application/xhtml+xml`, the error names what it is, for example "That link is a PDF, not a web page".
- **Cheerio for parsing.** HTML on real sites is often messy, and a parser handles broken markup and entities like `&amp;` properly. Regex doesn't.
- **Word count** is the visible text in `<body>`. `script`, `style`, `noscript`, `template`, `svg` and `iframe` are removed first, spaces are added around block elements so `<p>one</p><p>two</p>` counts as two words, and tokens with no letter or digit (like `|`) are skipped.
- **Missing fields say so.** No meta description shows "No meta description found" instead of quietly using `og:description`.
- **Character encoding.** The charset comes from the `Content-Type` header, then from `<meta charset>`, then UTF-8.
- **No framework on the front end.** It's one form and one result, so plain TypeScript keeps the bundle small (about 4 kB of JS). Page content is inserted as text, never as HTML.

## Errors

| What happened | Status | Message |
| --- | --- | --- |
| Empty input | 400 | Please enter a URL to check. |
| Not a URL | 400 | That doesn't look like a valid URL. |
| ftp, file, etc. | 400 | Only http and https links can be checked... |
| localhost or private IP | 400 | ...points to a private or local address... |
| Domain doesn't exist or won't connect | 502 | Couldn't find a website at ... |
| Took over 10 seconds | 504 | The site took longer than 10 seconds to respond. |
| 404 / 410 | 502 | That page wasn't found (404). |
| 401 / 403 | 502 | ...refused access to that page... |
| Bot-protection check (Cloudflare etc.) | 502 | ...is showing a bot-protection check instead of the page, so it can't be read automatically. |
| 5xx | 502 | ...returned a server error (503). |
| PDF, JSON, image, etc. | 415 | That link is a PDF, not a web page... |
| Over 2 MB | 413 | That page is larger than 2 MB... |

The tests cover each of these, including a check that a redirect to a private address is blocked and that private addresses are never fetched.

## What I'd do next

- **Pin the DNS result.** The address is checked before the fetch, but `fetch` resolves the name again, so a DNS record that changes between the two could still slip through. Connecting to the checked IP directly would close that gap.
- **Handle bot-protected and JavaScript-rendered pages.** Some sites answer with a bot-protection check, and pages that build their content in the browser come back with little text. Right now the tool says clearly when a site shows a bot check. A headless browser fallback could load those pages properly and read the real content.
- **Show more SEO details.** Canonical tag, robots meta, image alt text and heading outline would make this more useful for an audit.
- **Rate limit the endpoint** so it can't be used to hammer other sites.
