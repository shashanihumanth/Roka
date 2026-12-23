<!-- markdownlint-disable MD041 -->

## Summary

<!-- What changes, and why? Link the issue this closes. -->

## Checks run

- [ ] `pnpm lint`
- [ ] `pnpm format:check`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] `pnpm check:bundle`
- [ ] `pnpm test:e2e`
- [ ] `pnpm audit --audit-level high` for dependency changes
- [ ] Docker smoke test for Docker changes

## Pull request checklist

- [ ] Commits use Conventional Commits and every commit carries DCO sign-off (`git commit -s`).
- [ ] Tests cover the new behaviour; UI changes have Playwright coverage.
- [ ] Documentation is updated in README, CONTRIBUTING, GLOSSARY, or the ADRs where it changed.
- [ ] No telemetry, analytics, external fonts, CDNs, or runtime network requests were added.
- [ ] UI changes stay keyboard-operable with visible focus and meet WCAG 2.2 AA.
