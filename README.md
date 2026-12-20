# Pixel Police

[Open the checkout lab](https://mrforward.github.io/pixel-police/) · [Audit a HAR](https://mrforward.github.io/pixel-police/#audit) · [Download the Chrome extension](https://mrforward.github.io/pixel-police/pixel-police.zip) · [CI guide](CI.md)

![One sale. Three purchases? Pixel Police test checkout](public/share.png)

One test purchase fired three $129 GA4 hits within 263 ms. The lab shows the scripts that triggered them, then replays a second checkout with one handler. Inspect any row to see the IDs and source location when available.

**$258 is the sum of the two extra event payloads.** The recording cannot establish what an ad platform credited, what a customer paid or what a merchant saved.

## Reproduce it

1. Choose **Duplicate purchase tags** in the lab and replay the checkout. Open the third hit to see the thank-you page handler.
2. Click **Test fix**. The second recording retains only the checkout handler. Both files were captured with Chromium on an isolated test shop. All requests were intercepted and responses supplied locally.
3. Try **One sale across platforms**. One request each for GA4, Meta and Google Ads passes without a repeat.
4. Use **Audit my HAR** for your own checkout. Select **Compare a retest** after a code change. A missing destination is called out separately. **View report** exports a developer ticket with relative timings, anonymous source labels, amounts and next steps.

| Recorded test | Expected result |
| --- | --- |
| [Three scripts](recordings/duplicate.har) | Two extra hits, $258 in repeated payloads |
| [One handler](recordings/clean.har) | One purchase hit, zero repeats |
| [Three destinations](recordings/channels.har) | Zero repeats |
| [No transaction ID](recordings/missing.har) | Missing ID warnings without guessed matches |
| [Failed attempt and retry](recordings/failed.har) | One HTTP 503, one HTTP 204, zero repeats |
| [Conflicting values](recordings/conflict.har) | One repeat, no dollar estimate |

## Live Chrome DevTools panel

Unzip the extension. In `chrome://extensions`, enable Developer mode and choose **Load unpacked**. Pick the folder containing manifest.json. Open DevTools on a store you manage, select Pixel Police, then **Start capture** before placing a test order. Choose **Stop capture** after the confirmation page. Starting again resets the session.

![The extension running inside Chrome DevTools on the synthetic test](public/devtools.png)

The panel listens to [Chrome DevTools network events](https://developer.chrome.com/docs/extensions/reference/api/devtools/network) only during capture. It needs no credentials or persistent site access. It can show up to 200 recent hits and 10 issues. Capture stops at 5,000 purchase or conversion hits. The browser controls the underlying network log.

## Boundaries and privacy

- Known GA4 web collection routes, Meta browser pixel routes and labeled Google Ads conversions are supported. Unknown gateways, server events, private app SDKs and requests outside the capture window may be invisible. A Google Ads conversion may be a different goal.
- A repeat needs an HTTP 2xx response and the same platform, destination, event name and order ID. An event ID is used when the order ID is unavailable. Conflicting or absent amounts prevent valuation of that group. Currency totals stay separate.
- Multiple Google Ads transports are flagged for review separately. Failed or unknown responses never count as repeats. Platforms can [deduplicate transactions](https://support.google.com/analytics/answer/12313109?hl=en). Verify your destination reports before drawing financial conclusions.
- Record a single checkout and its reload in an authorized test environment. A HAR can contain secrets. Use Chrome’s sanitized export, keep it private, and avoid posting raw captures in tickets. The page processes files up to 50 MB in local memory. Reports omit original identifiers, links, cookies, headers and script names but retain amounts. Review before sharing.
- This is a static app with no account, tracking, backend or paid service. The extension is distributed as an unpacked ZIP.

## Build and test

Use Node 24, npm and Chrome. The command-line check uses only Node built-ins.

```sh
npm ci
npm test
npm run build
npm run dev -- --port 5297
```

In a second terminal run `npm run smoke` or `npm run smoke -- https://mrforward.github.io/pixel-police/`. To reproduce the extension test use `npx playwright install chromium --no-shell`, `npm run extension`, then `node qa/extension.mjs`. It loads the actual extension in a temporary Chrome for Testing profile, checks a test order, the source scripts, export redaction, stop, reset and separate properties.

`npm run record` regenerates the six synthetic traces with fresh timings. Only use the checked-in isolated fixture generator for these public files. Run `npm run build` afterwards. GitHub Pages serves the generated docs directory on main. [Third-party notices](public/notices.txt).
