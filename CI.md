# Check a recorded checkout in CI

Run a test purchase on a store you manage and export that browser session as a HAR. Capture from before checkout through the confirmation page. Use a test order, limit the recording to that session, and let the tracking requests finish. Keep the HAR private, even if you exported a sanitized copy.

With Node.js 22 or later, run the check from this repository.

```sh
npm run check -- recording.har
```

To require successful events from both GA4 and Meta, repeat the expected platform option.

```sh
npm run check -- recording.har --expect GA4 --expect Meta
```

Use `--expect GoogleAds` to require a labeled Google Ads conversion. A labeled conversion might represent a different goal, so isolate the checkout in the recording. Add `--strict` to fail for every issue the audit detects, including failed requests alongside successful ones.

## Exit codes

| Exit | Meaning                                                                                                                                         |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | At least one purchase or conversion returned HTTP 2xx and all enabled checks passed.                                                            |
| 1    | No purchase or conversion returned HTTP 2xx, a repeated purchase was detected, an expected platform was missing, or strict mode found an issue. |
| 2    | Invalid arguments, unreadable file or malformed HAR.                                                                                            |

## Machine-readable results

After your browser test writes its recording, add the following command as a CI step. The process exits with the check result, so a failing checkout can block a release.

```sh
node bin/check.mjs recording.har --expect GA4 --strict --json > pixel-police.json
```

Use Node directly for machine-readable output. npm can echo commands and file paths. The CLI prints aggregate counts, repeated amounts, issue categories and platform names. It omits URLs, filenames, individual identifiers, headers and request bodies. Keep the original HAR out of version control and avoid uploading it as a build artifact.

The check inspects recorded browser traffic only. HTTP success cannot confirm that a platform credited a conversion. A repeated purchase value describes the payloads observed in the recording. It does not establish duplicate customer charges, counted revenue or ad spend.
