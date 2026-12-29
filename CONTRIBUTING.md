# Contributing to Holistic Portfolio Projects

Thank you for exploring this repository! Each project lives in its own isolated directory with independent dependencies and test suites.

## Local Workflow
1. Clone the repository and open `HolisticProject` in VS Code.
2. Follow the per-project setup commands in [README.md](./README.md).
3. Run the relevant test suite before opening a pull request:
   - `project-1-spendlens`: `python -m pytest -v`
   - `project-2-caresync/server`: `npm test`
   - `project-3-aegisnet/backend`: `python -m pytest -v`
4. Keep commits scoped with Conventional Commits (`feat(spendlens): ...`, `fix(caresync): ...`, `docs(aegisnet): ...`).
