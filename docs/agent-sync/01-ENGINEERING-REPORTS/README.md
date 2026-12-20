# 01-ENGINEERING-REPORTS — mirrored in full

Source: Drive `RAGE-OF-FIGHT — Agent-Sync / 01-ENGINEERING-REPORTS`
(`1Iuivx3CkmAqhoc7RVV-KuNxJmiOxKfxL`). Seven files existed at the 2026-12-20 sync-3 snapshot; **all
seven are copied here byte-for-byte**, with their original names.

| Report | Local file | Drive id | Bytes | Date | Task |
|---|---|---|---|---|---|
| ENG-RPT-20261220-01 | `ENG-RPT-20261220-01-baseline-audit-c888484.md` | `1BtoJq4yb-pntdWtvugUitu_XS1JeUFEZ` | 14,679 | 2026-12-20 | TASK-BASELINE-AUDIT-01 (read-only) |
| ENG-RPT-20261220-02 | `ENG-RPT-20261220-02-eng01-touch-targets-94ae5f6.md` | `1gj50jJukdhiQXwKvNmSRhPbJnOhDvDo5` | 12,789 | 2026-12-20 | TASK-ENG-01 |
| ENG-RPT-20261220-03 | `ENG-RPT-20261220-03-eng02-pause-and-toggle-emote-373e4d6.md` | `1fqmXu870DV6wW9sqw_Z2iaZrzOE16naR` | 11,401 | 2026-12-20 | TASK-ENG-02 |
| ENG-RPT-20261220-04 | `ENG-RPT-20261220-04-infra01-agent-sync-mirror-4b198a0.md` | `1nLtRzglGyTyflGKFK1CNN0nenbS3T4j3` | 12,229 | 2026-12-20 | TASK-INFRA-01 |
| ENG-RPT-20261220-05 | `ENG-RPT-20261220-05-project-audit-01-4b198a0.md` | `1qvp7V9wZGrj0x-wUlDsQMQP-cg3m8U9h` | 62,675 | 2026-12-20 | PROJECT-WIDE-AUDIT-01 (read-only) |
| ENG-RPT-20261220-06 | `ENG-RPT-20261220-06-agent-sync-sync2-and-audit-report.md` | `1CEHYNO1fBXPT5QRSZt0jzCYZFHKV-vsV` | 6,900 | 2026-12-20 | TASK-INFRA-01 / PROJECT-WIDE-AUDIT-01 (B) |
| XP-ENTRY-ENG-LEAD-01 | `XP-ENTRY-ENG-LEAD-01-20261220.md` | `17Fx87yA_YHLeCAejaZ9Wb-oDrAotFZV7` | 2,746 | 2026-12-20 | XP entries XP-045…XP-047 |

Links: `https://drive.google.com/file/d/<id>/view`

Sizes above are the Drive-reported sizes; every local file matches its source byte size exactly
(checked with `wc -c` and re-checked by `tools/check-agent-sync.mjs`).

## Reading order

1. **ENG-RPT-20261220-01** — baseline audit at `c888484`: repository integrity, documentation drift,
   architecture, gameplay coverage, gates actually executed, findings ENG-01…ENG-07, and the
   recommendation that produced TASK-ENG-01.
2. **ENG-RPT-20261220-02** — TASK-ENG-01 at `94ae5f6`: the `transform: scale(.9)` root cause, the
   arc re-spacing, `HUD_MIN_TARGET`, the new static regression test and the live probe.
3. **ENG-RPT-20261220-03** — TASK-ENG-02 at `373e4d6`: `pause-btn` 44×30 → 44×44 with the chip
   painted inside, and the `view-toggle`/`emote-btn` cascade tie that made the toggle unreachable.
4. **XP-ENTRY-ENG-LEAD-01** — three reusable lessons (transient-UI evidence, measure-before-editing,
   sandbox time skew at ~0.4× wall clock). Not appended to the shared `XP-REPORT.md` because the
   connector has no atomic append; the coordinator must decide how to merge it.

## Standing conclusions a future session must not lose

- **TASK-ENG-01 is PARTIAL, not closed.** Only box geometry and centre hit routing are measured.
  Real hit shape, multi-touch, safe-area insets, other modes/custom layouts and physical devices are
  unverified.
- **No physical-device qualification exists** for FPS, thermals, memory or real WebView behaviour.
- **`tools/hud-audit-server.py` 404s the four `src/ui/styles/*.css` imports**, so that fixture
  measures unstyled markup. Independently reproduced by Engineering and QA. P2, still open.
- **`project-manifest.json` has no verified-build record for HEAD** (ENG-02). P1, still open.
- 1,711 unit tests pass at `373e4d6`; the branch is 239+ commits ahead of `main`, which still
  carries `unity-reconstruction/` and `recovered/` — a plain merge would delete ~1.67 M lines.
