# Muse Bug Report: Missing Shell Access

## Why it lacks shell access

**What `muse` is (this host):** `/home/sherlockhums/.local/bin/muse` (launcher v4) → `muse-bin-1.5.5-R11585.1` (ELF, x86_64). Auth/config are present (`~/.config/muse/auth.json`); the workspace is trusted for `agent-phalanstere`.

**Root cause:** Muse’s shell tool runs inside its Linux sandbox (Bubblewrap) by default. On this host the sandbox cannot start, so the shell command never executes.

- **Repro** (inside `agent-phalanstere`):
  ```bash
  muse exec --disable-approval --trust-workspace --max-model-steps 3 "Run this shell command and report the exact result: echo SHELL_OK"
  ```
  Result:
  ```
  muse: workspace root: /home/sherlockhums/systems-lab/infrastructure/agents/agent-phalanstere (cwd default)
  muse: workspace trust: trusted source=run-flag
  muse: reasoning effort: high (default for this model)
  muse: The Linux sandbox uses Bubblewrap and needs access to create user namespaces.
  The command didn't run — the execution environment failed before it started:

  bubblewrap setup failed before command execution: bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted

  No output was produced, so I can't report a `SHELL_OK` result.
  ```

- **Direct bwrap check fails the same way:**
  ```bash
  bwrap --ro-bind / / --dev /dev --proc /proc --unshare-all --new-session --die-with-parent /bin/true
  # bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted (exit 1)
  ```
  `bwrap 0.9.0` is installed (`/usr/bin/bwrap`).

- **System setting blocking unprivileged user namespaces (required by bwrap):**
  ```
  kernel.apparmor_restrict_unprivileged_userns = 1
  kernel.unprivileged_userns_clone = 1
  ```
  Host: `Linux srv1313560 6.8.0-155-generic #155-Ubuntu SMP PREEMPT_DYNAMIC ... x86_64 GNU/Linux`.

- **Not the cause:** `--disable-shell` / `--disable-write` remove capabilities (opposite direction); they were not set. The failure is the sandbox failing to initialize before the command runs.

## How to get shell access back

Pick one:

1. **Per-run workaround (no system change).** Run muse with the sandbox off for a trusted workspace, e.g.:
   ```bash
   muse exec --trust-workspace --disable-sandbox ...
   ```
   Or `--yolo` to also disable approval and trust the workspace for that run (see `muse exec --help`, “Safety…”). This removes Muse’s shell sandbox for that run (so the shell command executes unsandboxed).

2. **Fix the sandbox (system change, needs admin; security tradeoff).** Allow unprivileged user namespaces for bwrap / relax the AppArmor restriction (e.g. adjust `kernel.apparmor_restrict_unprivileged_userns`, or add an AppArmor profile permitting bwrap to create user namespaces), then re-test with:
   ```bash
   bwrap --ro-bind / / --dev /dev --proc /proc --unshare-all --new-session --die-with-parent /bin/true
   ```
   Only do this if you are comfortable with the host security implications of enabling unprivileged user namespaces.
