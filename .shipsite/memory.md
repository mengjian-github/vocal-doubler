# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-27 · 保留原分库、定价、权益和免费三分钟本地处理，不改定价与免费额度。 — owner's words: "保留原分库、定价、权益和免费三分钟本地处理" — examples, not rules: 181秒免费; 180秒应能处理 — why: 操作者要求在修复缺陷的同时不动已有的商业设定。 (from owner)
- 2026-12-27 · 导出测试沿用原稿，用真实音频核对：混合为零时结果应匹配原采样，181秒免费、坏音频报错、180秒可处理。 — owner's words: "沿原稿用真实音频核对导出，混合为零时应匹配原采样，181秒免费及坏音频应报错，180秒应能处理。" — examples, not rules: 混合为零时匹配原采样; 181秒报错; 180秒可处理 — why: 修复导出与参数问题时必须用真实音频验证既有验收标准仍然成立。 (from owner)

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
- 2026-12-30 · trial_task production measurement: no trustworthy server settlement exists for device-local audio jobs; browser events with name trial_task are rejected (/api/_site/events), backend/trial-task.mjs is ready for a verified — why: Audio is decoded/widened in the browser with no upload or server job evidence; completion reports come from the page and cannot prove usable delivery or the entitlement reserved (task requires no invented records, no new uploads, server-only trial_task). (from run_3b3f2f19-d73)
- 2026-12-27 · Live payments blocked: owner-payments-f85d35b0.xjtumj.workers.dev gateway registry (ingress Map in its script) has no entry for prj_dd890aba-083, and group-1 worker lacks SITE_DD890ABA_083 binding+key, so POST /probe/prj — why: Probe and gateway script download (Cloudflare API) both confirm 404/absent entry; task requires verified relay before any live writes (catalog, PAYMENT_* keys). (from run_32dca05d-564)
- 2026-12-27 · QA keeps finding: real-use-run:vocal-doubler-widen: no tool surface [data-capability="vocal-doubler-widen"] on /, in Chromium — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_7006e34d-c70-infra-qa)
- 2026-12-26 · QA keeps finding: commerce:site-payment-redirect: Stripe preview scope mismatch — Stop checkout. Verify the preview deployment, selected provider, project and test mode before changing any binding. Do not change credenti — why: it blocked 3 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_75175385-3ae-infra-qa)

## Lessons
- 2026-12-28 · tool_specs 验收样例格式：断言用对象形式 {"kind":"contains","value":"…"}（"contains:x" 字符串会被当 non-empty 拒）；文件输入的错误案例用 files["<input>"]={name,mimeType,base64} 嵌真实字节，不在 given 里写文件名；input id 规范化为 kebab-case；idle 案例仍须给至少一个字面值。 — why: vocaldoubler vocal-doubler-widen 工具两轮被 tool-spec-acceptance-invalid 拒，按 gate 提示改后通过。 (from run_1b81fb39-8ad-design)
- 2026-12-28 · check_design 的 components 检查只在 prose（契约前的文字）里找控件规格：primary/secondary button、not-ready 态、select、slider 必须在 prose 用英文名写出三态（rest/hover/not-ready/focus），写在 variant_defaults 或 visual_recipe.css 里不被读取。 — why: vocaldoubler 设计轮：控件规格写进 variant_defaults 与 visual_recipe 后检查仍失败，补进 prose 立即通过。 (from run_1b81fb39-8ad-design)
