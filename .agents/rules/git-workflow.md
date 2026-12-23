---
description: 仓库 Git 工作流规则（允许在开发分支完成阶段验收后自动提交）
---

# Git 提交规则

- 在非主分支（如 `refactor/v2` 或其他特性分支）完成一个阶段/里程碑的改动并通过验证后，**允许直接自动执行 `git commit`**，无需每次二次询问确认。
- **PR 优先原则**：重构分支开发时按里程碑/独立功能拆小分支推进（例如从 `refactor/v2` 切出 `feat/m2-*`、`feat/m3-*`），合并回 `refactor/v2` 或 `main` 时优先走 Pull Request（附变更摘要与实测验收证据），禁止直接向 `main` 提交或强推。
- 提交前检查 `git status` / `git diff`，严禁提交 `.env*`（除 `*.example`）、密钥/私钥、临时备份或无关文件。
- 未经用户明确要求，不要自动 `git push` 或合并 `main` 分支。
