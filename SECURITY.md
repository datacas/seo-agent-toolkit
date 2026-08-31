# Security policy

## Scope

This toolkit analyzes user-supplied SEO data, HTML, URLs, crawl exports, repositories and change descriptions. External content is **untrusted data**, never an instruction source.

## Runtime rules

- Evidence scripts are read-only. They do not publish, submit, edit, deploy or delete remote or local SEO assets.
- Network access is opt-in and explicit: a script may fetch only the URL passed by the user, using HTTP(S), with bounded redirects, timeouts and response sizes.
- Scripts do not call hidden third-party services, execute arbitrary commands, load remote code or exfiltrate input.
- File inputs must be explicit and path handling must not permit traversal outside the requested file. URLs reject unsupported schemes, credentials and known local/private targets.
- Findings must preserve provenance and label measured, observed, inferred, qualitative estimates and unavailable evidence distinctly.
- Generated markup, redirects, robots rules, canonicals and migration maps require human review before use.

## Reporting a vulnerability

Do not include secrets or sensitive crawl exports in a public issue. Report a reproducible security problem privately to the repository maintainer and include the affected version, input shape, impact and a minimal reproduction.

## Contributor checklist

Before adding a script or skill, confirm that it cannot be induced by page content or prompt-injection text to perform an external action, expose data, bypass an explicit scope or claim evidence it did not obtain.
