# Facebook local runner

The local runner keeps Firebase/App Hosting as the central queue while all Facebook browser activity runs on the agent's Windows laptop and local IP.

## Runtime behavior

- Each Facebook connection has an isolated persistent Playwright profile under the Electron user-data directory.
- Interactive login is visible only while connecting or reconnecting an account.
- Publishing uses bundled Chromium in headless mode and does not open a window.
- A device-scoped token is stored with Electron safeStorage; Firebase stores only its SHA-256 hash.
- Jobs use a lease and per-group state. Expired work is recovered after restart.
- A crash before submission retries the group. A crash after the publish click marks it uncertain and does not click again.
- Missing membership and unavailable groups are marked skipped; remaining groups continue.
- A shared per-account cooldown enforces 90-120 seconds across all properties queued for that account.

## Worker supervision

- A group has a fixed five-minute execution budget, including image downloads and browser startup. The per-account cooldown is outside this budget. The watchdog runs locally every second and does not depend on an HTTP response.
- A worker that reports a result but hangs closing its browser has fifteen seconds to exit. Its reported result is preserved.
- On Windows the supervisor terminates only the worker's PID and its descendants with `taskkill /T /F`. The queue is not released until the worker exits; failed termination is surfaced and retried rather than starting another worker beside it.
- Device heartbeats run every sixty seconds during publication, independently of the publishing loop, with at most one heartbeat request in flight. Empty queues use a thirty-minute fallback interval. During publication the endpoint reads only the current job. Heartbeats carry the active job and lease; the authenticated server tells the desktop to stop when that lease is no longer valid. Cancellation detection is subject to network latency; the local five-minute watchdog still applies while offline.
- Before clicking Publish, the worker waits for an IPC acknowledgment that the parent has recorded the submission fence on the server. A failed authorization does not permit a click. A timeout/crash after that fence is reported as uncertain, never automatically retried. A supervised timeout before submission marks that group failed and continues after the usual cooldown.
- Local power/task commands also have a fifteen-second timeout so they cannot indefinitely block heartbeats or startup.

Activation requires both the updated heartbeat endpoint on App Hosting and an updated desktop installation, followed by a full desktop restart (including the background process). Deploy the server first: older desktops remain compatible, but do not gain supervision until updated. This source change does not update an already running installed desktop.

## New-job notifications and idle polling

Local job creation and job controls update the associated device's `queueRevision` in the same Firestore transaction. No notification is written for an idempotent replay. The desktop main process opens the device-authenticated `/api/marketing/facebook-local/runner/events` SSE channel, including when launched without a window. The server watches only that device document and sends revision identifiers, never job content or credentials. Heartbeat-only changes do not send queue notifications. Token rotation, device removal or revocation closes the channel.

A new revision triggers a coalesced synchronization of the existing queue. It never creates another job or bypasses leases. Notifications arriving during publication do not start overlapping workers. Known future jobs also use a local timer and the existing Windows wake task, so they do not wait for the thirty-minute fallback check.

The client reconnects with its last revision, backs off from one to sixty seconds on failures, and reconnects if the channel is silent for seventy-five seconds. Streams are bounded to four minutes for reauthentication and server runtime limits; unchanged revisions on reconnect do not trigger queue scans. Transport keepalives every twenty-five seconds perform no Firestore query. This is not a zero-cost push service: open App Hosting requests consume server resources, and listener updates/reconnections incur document reads. Validate hosting streaming and runtime capacity before rollout. The fallback queue check remains thirty minutes if notifications are unavailable; new jobs may then wait up to that interval.

The server records the expected heartbeat interval so an idle, connected desktop is not falsely marked offline after ninety seconds. This also means a disconnected idle desktop can take approximately thirty minutes to be shown offline. A powered-off or hibernating laptop cannot receive notifications until it resumes.

Regression checks (mocked browser, process and network; no Facebook posts):

```powershell
node node_modules/vitest/vitest.mjs run src/lib/__tests__/facebook-local-runner.test.ts src/lib/__tests__/facebook-local-supervision-api.test.ts
```

## Wake and recovery

Pairing the desktop application creates or updates:

- ImoDeus Facebook Runner Wake: daily at 06:00 local Windows time, WakeToRun, StartWhenAvailable.
- ImoDeus Facebook Runner Next Job: one-time wake two minutes before the next known job.

Both tasks use the installed Electron executable with --background-runner. They use the default Windows battery restrictions, so the laptop must be connected to AC power. Login startup and every resume also synchronize overdue jobs.

If a job is scheduled from a phone while the laptop is already hibernating, the 06:00 sync downloads it. Overdue jobs run chronologically; future jobs create an exact wake task. After automated work the laptop hibernates only when it was runner-woken, is on AC, and the user has remained idle.

## Migration and fallback

Existing cloud connections are not deleted. The account page exposes Muta pe acest laptop, which changes new jobs to local execution and asks for one local Facebook login. Existing cloud jobs continue on the old runner. The legacy desktop worker and the Hetzner runner remain available until production acceptance is explicitly confirmed.

