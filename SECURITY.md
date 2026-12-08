# Security Policy

## Supported versions

The `main` branch and the latest tagged release receive security fixes.
The project is currently a **0.5.x preview**; older snapshots are not supported.

## Reporting a vulnerability

Please **do not** open a public issue for a vulnerability.
Report it privately through GitHub Security Advisories:

<https://github.com/Leviathan916/dah-Go-go-Soul/security/advisories/new>

If Advisories are unavailable, contact the maintainer listed in `CODEOWNERS` (or the repository owner) and include:

- affected version / commit;
- a minimal reproduction;
- impact (local file read, SSRF, RCE, credential exposure, etc.);
- whether the issue is reachable from the DSH plugin, the standalone service, or both.

Do not include live tokens, model files, private SGFs, or personal data in the report.
Expected first response: within 7 days. Please allow coordinated disclosure before publishing details.

## Security boundaries

- **KataGo is a local subprocess.** The project does not bundle a KataGo binary or model; users supply and license them.
- **Link import is SSRF-guarded.** `packages/kifu-adapter` rejects localhost/private/reserved addresses, pins a validated public IP for the actual connection, validates every redirect, and caps responses at 5 MB. DNS rebinding is mitigated by connecting to the pinned IP; it is not a general-purpose web proxy.
- **FoxWQ chessid import is end-to-end verified; OGS uses its public SGF API.** GIB/NGF/share-page paths are experimental and may require login/JS; the importer never uses cookies or credentials and never bypasses a login wall.
- **Do not expose the standalone service to the public internet.** It authenticates with a local Bearer token and is intended for `127.0.0.1` or a trusted LAN.
- **Untrusted SGF.** Imported SGF is parsed with a trust flag; illegal/unsafe positions are surfaced and analysis tools refuse to treat them as trusted.
- **Third-party data.** MakaGO/collection packs are user-provided; verify their license and SHA-256 manifest before installing.
