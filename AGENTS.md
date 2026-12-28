# Development rules

- Commits carry the configured human Git identity only. Never add another author, committer or contributor, a co-author trailer, or a line saying how the change was made.
- Preserve third-party license notices.
- Read docs/development.md before changing anything. It says where things live and how to look at the result.
- Edit src/ and public/, then regenerate dist/ with npm run build.
- Run npm run lint, npm run format:check, npm test, and npm run build before committing.
- Keep simulation independent of the browser. Add meaningful regression tests for gameplay changes.
- Changes to how players move must be looked at, not just tested: use tools/film.mjs and tools/motion.mjs.
- Keep the hosted Site invitation-only. GitHub Pages publishing is manual.
- Commit only when the user explicitly asks. Show the commit summary and wait for the user's publication decision before pushing or deploying.
- Keep commercial research and docs/future-plan.md out of commits. Both are ignored.
