# Security policy

## Reporting a vulnerability

Report vulnerabilities privately through GitHub's [private vulnerability reporting](https://github.com/shashanihumanth/Roka/security/advisories/new). Please do not open a public issue for a security problem.

Include the affected commit or version, steps to reproduce, and the impact you can see. Do not include calendar data, credentials, or other secrets in the report.

## Supported versions

Roka has no released versions yet. Security fixes land on the default branch.

## Scope

The privacy boundary is part of Roka's security. Roka stores calendar data in a local SQLite database and makes no runtime network requests; the server listens on loopback only. A report that data leaves the machine, a request goes somewhere outside loopback, or the database is exposed is a security issue and should use the private route above.
