# Local-only, single-user instance

Roka is a privacy-first calendar for one person on their own laptop, so the server binds to `127.0.0.1` only and has no accounts, login, LAN access, telemetry, or external runtime requests. Data lives in a plain SQLite file protected by the operating system and disk encryption; we deliberately do not add an application passphrase in v1, because key management adds real complexity without protecting against a compromised unlocked session. Mutating requests are restricted to same-origin callers so a web page open in the same browser cannot change local data.

## Consequences

- Phone or LAN access, multi-user support, and app-level encryption require a deliberate future decision and real authentication and transport security; they are not small add-ons.
- The README must state plainly that the database is unencrypted at rest.
