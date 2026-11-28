# CLAUDE.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

---

## Project Rules — CEORE / C-ORE ecosystem

**Three apps share ONE Supabase backend** (project `almrxzzsnunbmbozdcgy`):
- **CRM** — crm.ceore.si — **this repo** (`Aditya4603/CEORE-CRM`)
- **Task Manager** — tasks.ceore.si (`Aditya4603/CEORE-Tasks`)
- **C-ORE boardroom** — boardroom.c-ore.in (Emergent-built; `Aditya4603/C-ORE-`)

### Security (never break these)
- App code uses ONLY the Supabase `sb_publishable` (anon) key. NEVER put the `sb_secret` / service_role key in frontend code.
- Treat `dev@oark.in` as private. Never send it to any external service without explicit approval.
- Don't enter passwords to authenticate on production sites. The user manages FTP/admin secrets themselves.
- The admin password was exposed in chat and is weak — rotating it is a pending task (don't write its value anywhere).

### Backend reality
- Supabase is on the FREE plan → cold-start latency (measured 3.7–13.5s). This causes timeout-type bugs (e.g. onboarding "Couldn't save"). A Pro upgrade is pending. Weigh latency before blaming code.

### Working method (reinforces the four principles above)
- **Done = proven, not deployed.** Capture real evidence — SQL query results, network responses, direct measurement — before declaring success.
- Independently verify every claim from Emergent (the boardroom tool). It has been wrong before.
- After any deploy, confirm the **live bundle hash actually changed** before saying it's live.

### Deploy
- Push to `main` → GitHub Actions builds and FTP-deploys to Hostinger.
- The boardroom (C-ORE) is built/deployed by Emergent, not from these repos — changes there go through Emergent prompts.
