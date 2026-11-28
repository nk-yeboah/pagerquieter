# Security Policy

## Supported versions

PagerQuieter is a portfolio project and is not intended for production use.
Only the latest version on the `main` branch is supported.

| Version | Supported |
| --- | --- |
| `main` | Yes |
| Older commits or tags | No |

## Reporting a vulnerability

If you find a security vulnerability, please do **not** open a public GitHub
issue.

Report it privately through [GitHub Security Advisories](https://github.com/nk-yeboah/pagerquieter/security/advisories/new)
or contact the repository owner through GitHub.

Include:

- A clear description of the issue
- Steps to reproduce it
- The affected URL, route, or file
- Any proof-of-concept request or payload
- Your assessment of the impact

I will review reports as soon as practical. Because this is a personal
portfolio project, there is no guaranteed response or fix timeline.

## Scope

This project uses synthetic observability data and does not connect to
production monitoring systems, paging providers, or third-party APIs at
runtime.

The following are in scope:

- Vulnerabilities in the application code
- Authentication, authorization, or session-handling issues
- Injection, cross-site scripting, or server-side request forgery issues
- Insecure handling of user-supplied input
- Dependency vulnerabilities with a practical exploit path

The following are out of scope:

- The Freebuff hosting platform, Cloudflare infrastructure, or GitHub itself
- Vulnerabilities requiring access to a private development environment
- Reports based only on automated scanner output without a demonstrated issue
- Issues in dependencies that do not affect this application

## Safe development

Do not commit secrets, API keys, tokens, or environment files. Local
development uses synthetic data and does not require external service
credentials.
