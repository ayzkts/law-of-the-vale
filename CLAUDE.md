# Vadi'nin Yasası: Kül ve Taç

## Architecture
- Treat CONTRACT.md as the authoritative module contract.
- Preserve existing APIs, window.LV namespace, IIFE architecture and file:// compatibility.
- No external runtime libraries, engines, fonts or assets.
- Preserve Turkish UI, medieval fantasy aesthetics and 60 FPS target.
- Do not modify protected core files without explicit approval.

## Token Efficiency
- Read only relevant files and contract sections, including required core files.
- Avoid redundant file reads, tool calls and repository scans.
- Use RTK for supported terminal commands when available.
- Keep responses and agent reports concise.
- Avoid unnecessary explanations, summaries and documentation.
- Make targeted changes instead of rewriting entire modules.
- Stop when acceptance criteria are met.

## Multi-Agent
- Preserve existing A/B/C/D responsibilities in CONTRACT.md.
- Use parallel agents only when independent tasks justify their cost.
- Prevent overlapping file edits.
- Do not spawn additional agents unnecessarily.
- Reuse existing implementations and shared interfaces.
- Report only changes, test results and blockers.

## Quality
- Avoid overengineering, placeholder mechanics and duplicated code.
- Prioritize gameplay depth, responsiveness and visual consistency.
- Avoid generic AI-generated dialogue, quests and UI text.
- Use Humanizer for player-facing narrative text when needed.
- Use Caveman light mode for technical reports when available.
- Use Game Engine skill only for relevant development tasks.

## Testing
- Prefer the existing tools/smoke.ps1 test system.
- Use Playwright for additional browser and gameplay tests when needed.
- Check regressions, console errors and frame timing.
- Never claim tests passed without running them.
- Do not add development tools as runtime dependencies.

## Work Pace
- Target 20–30 minutes per batch; split large work into smaller batches up front.
- Do not rerun the same test without a reason; do not repeat passing tests.
- Do not spend time perfecting test bots; a bot only needs to exercise the feature. Use documented shortcuts instead.
- Separate real game bugs from test-automation bugs; report them separately.
- Max 3 focused attempts per problem; if unsolved, report it and continue or ask for approval depending on severity.
- At 30 minutes, stop at a safe point and report remaining work.
- Log non-critical flaky test issues in ROADMAP.md as technical debt.
- Never hide critical bugs or loosen tests to make them pass.
- No unnecessary workflows or parallel agents.
- If a single operation exceeds 5 minutes, evaluate why.
- Use Caveman light and working RTK commands to reduce token use.

## Communication
- Respond in Turkish.
- Be concise, natural and direct.
- Preserve correctness and functionality over token savings.
