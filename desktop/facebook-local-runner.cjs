const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { watchFacebookQueue } = require('./facebook-queue-events.cjs');

const DAILY_TASK = 'ImoDeus Facebook Runner Wake';
const NEXT_TASK = 'ImoDeus Facebook Runner Next Job';
const HEARTBEAT_MS = 60_000;
const IDLE_HEARTBEAT_MS = 30 * 60_000;
const GROUP_TIMEOUT_MS = 5 * 60_000;
const NEAR_JOB_MS = 3 * 60_000;
const IDLE_BEFORE_SLEEP_SECONDS = 180;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeConnectionId(value) {
  const id = String(value || '');
  if (!/^[A-Za-z0-9_-]{8,160}$/.test(id)) throw new Error('Invalid Facebook connection id.');
  return id;
}

function psQuote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function windowsExecutable(name) {
  const windowsRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  return path.join(windowsRoot, 'System32', name);
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...options,
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Comanda locala nu a raspuns in 15 secunde.'));
    }, 15_000);
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error((stderr || stdout || command + ' failed').trim()));
    });
  });
}

function createFacebookLocalRunner({
  app,
  safeStorage,
  powerMonitor,
  powerSaveBlocker,
  isDev,
  onStatus,
  launchReason,
}) {
  const rootDir = path.join(app.getPath('userData'), 'facebook-local-runner');
  const configPath = path.join(rootDir, 'device.json');
  const jobsDir = path.join(rootDir, 'claims');
  const profilesDir = path.join(app.getPath('userData'), 'facebook-local-profiles');
  let config = null;
  let running = false;
  let syncPromise = null;
  let heartbeatTimer = null;
  let nearJobTimer = null;
  let sleepTimer = null;
  let blockerId = null;
  let connectingProcess = null;
  let stopped = false;
  let lastError = null;
  let nextWakeAt = null;
  let lastSeenAt = null;
  let activeWorker = null;
  let heartbeatPromise = null;
  let queueHasWork = true;
  let stopQueueEvents = null;
  let queueWakePending = false;

  function scheduleMonitor() {
    clearTimeout(heartbeatTimer);
    if (!stopped) heartbeatTimer = setTimeout(() => void monitor(), activeWorker || queueHasWork ? HEARTBEAT_MS : IDLE_HEARTBEAT_MS);
  }

  function startQueueEvents() {
    stopQueueEvents?.();
    stopQueueEvents = watchFacebookQueue({
      url: config.apiBase + '/api/marketing/facebook-local/runner/events', headers: deviceHeaders,
      onQueue: () => {
        if (stopped) return;
        queueWakePending = true;
        queueHasWork = true;
        scheduleMonitor();
        if (activeWorker) void monitor();
        else void syncNow('queue-notification');
      },
      onRevoked: () => {
        lastError = 'Notificarile runnerului necesita reautorizarea laptopului.';
        void terminateWorker(activeWorker, lastError); emitStatus();
      },
      // The periodic queue check remains the fallback while the stream reconnects.
    });
  }

  // Never release the queue until the actual worker has exited. On Windows,
  // terminate its browser descendants too, so the profile is not left locked.
  async function terminateWorker(worker, reason) {
    if (!worker || worker.exited || worker.terminating) return;
    worker.reason ||= reason;
    worker.terminating = true;
    try {
      if (process.platform === 'win32') {
        await runProcess(windowsExecutable('taskkill.exe'), ['/PID', String(worker.child.pid), '/T', '/F']);
      } else {
        worker.child.kill('SIGKILL');
      }
    } catch (error) {
      if (!worker.exited) { lastError = 'Procesul Facebook nu a putut fi oprit: ' + error.message; emitStatus(); }
    } finally {
      worker.terminating = false;
    }
  }

  async function monitor() {
    if (!config || stopped) return;
    try {
      await heartbeat();
      if (!syncPromise && !stopped) void syncNow('monitor');
    } catch (error) {
      lastError = error.message;
      if ([401, 403].includes(error.status)) void terminateWorker(activeWorker, 'Accesul runnerului a fost revocat.');
      emitStatus();
    } finally {
      scheduleMonitor();
    }
  }

  function status() {
    return {
      paired: Boolean(config),
      running,
      deviceId: config?.deviceId || null,
      agencyId: config?.agencyId || null,
      apiBase: config?.apiBase || null,
      lastSeenAt,
      lastError,
      nextWakeAt,
      launchReason,
      wakeTasksConfigured: Boolean(config) && !isDev,
    };
  }

  function emitStatus() {
    onStatus?.(status());
  }

  async function readConfig() {
    try {
      const raw = JSON.parse(await fs.readFile(configPath, 'utf8'));
      if (!raw.encryptedToken || !safeStorage.isEncryptionAvailable()) return null;
      return {
        ...raw,
        deviceToken: safeStorage.decryptString(Buffer.from(raw.encryptedToken, 'base64')),
      };
    } catch {
      return null;
    }
  }

  async function saveConfig(value) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows credential encryption is not available.');
    }
    await fs.mkdir(rootDir, { recursive: true });
    const encryptedToken = safeStorage.encryptString(value.deviceToken).toString('base64');
    const persisted = { ...value, encryptedToken };
    delete persisted.deviceToken;
    await fs.writeFile(configPath, JSON.stringify(persisted, null, 2) + '\n', 'utf8');
    config = value;
  }

  function deviceHeaders() {
    if (!config) throw new Error('Local Facebook runner is not paired.');
    return {
      Authorization: 'Device ' + config.deviceToken,
      'Content-Type': 'application/json',
      'X-Imodeus-Agency-Id': config.agencyId,
      'X-Imodeus-Device-Id': config.deviceId,
    };
  }

  async function deviceRequest(pathname, body = {}) {
    const response = await fetch(config.apiBase + pathname, {
      method: 'POST',
      headers: deviceHeaders(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(70_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.message || 'Local runner API returned ' + response.status + '.');
      error.status = response.status;
      error.payload = payload;
      throw error;
    }
    return payload;
  }

  async function runPowerShell(script) {
    const executable = process.platform === 'win32' ? windowsExecutable('WindowsPowerShell\\v1.0\\powershell.exe') : 'powershell.exe';
    return runProcess(executable, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script]);
  }

  function taskArguments(reason) {
    return '--background-runner --wake-reason=' + reason;
  }

  async function configureDailyWake() {
    if (isDev || process.platform !== 'win32') return;
    const executable = process.execPath;
    const script = [
      '$action = New-ScheduledTaskAction -Execute ' + psQuote(executable) + ' -Argument ' + psQuote(taskArguments('daily-sync')),
      '$trigger = New-ScheduledTaskTrigger -Daily -At 6:00AM',
      '$settings = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable -Hidden -ExecutionTimeLimit (New-TimeSpan -Hours 6)',
      'Register-ScheduledTask -TaskName ' + psQuote(DAILY_TASK) + ' -Action $action -Trigger $trigger -Settings $settings -Description ' + psQuote('ImoDeus local Facebook runner daily sync at 06:00 Europe/Bucharest') + ' -Force | Out-Null',
    ].join('; ');
    await runPowerShell(script);
    app.setLoginItemSettings({
      openAtLogin: true,
      args: ['--background-runner', '--wake-reason=startup'],
    });
  }

  async function configureNextWake(isoValue) {
    nextWakeAt = isoValue || null;
    emitStatus();
    if (isDev || process.platform !== 'win32') return;
    if (!isoValue) {
      await runPowerShell('Unregister-ScheduledTask -TaskName ' + psQuote(NEXT_TASK) + ' -Confirm:$false -ErrorAction SilentlyContinue').catch(() => undefined);
      return;
    }
    const due = new Date(isoValue).getTime();
    const wakeAt = new Date(Math.max(Date.now() + 60_000, due - 2 * 60_000));
    const localStamp = [
      wakeAt.getFullYear(),
      String(wakeAt.getMonth() + 1).padStart(2, '0'),
      String(wakeAt.getDate()).padStart(2, '0'),
    ].join('-') + ' ' + [
      String(wakeAt.getHours()).padStart(2, '0'),
      String(wakeAt.getMinutes()).padStart(2, '0'),
      String(wakeAt.getSeconds()).padStart(2, '0'),
    ].join(':');
    const script = [
      '$culture = [Globalization.CultureInfo]::InvariantCulture',
      '$at = [DateTime]::ParseExact(' + psQuote(localStamp) + ', ' + psQuote('yyyy-MM-dd HH:mm:ss') + ', $culture)',
      '$action = New-ScheduledTaskAction -Execute ' + psQuote(process.execPath) + ' -Argument ' + psQuote(taskArguments('scheduled-job')),
      '$trigger = New-ScheduledTaskTrigger -Once -At $at',
      '$settings = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable -Hidden -ExecutionTimeLimit (New-TimeSpan -Hours 6)',
      'Register-ScheduledTask -TaskName ' + psQuote(NEXT_TASK) + ' -Action $action -Trigger $trigger -Settings $settings -Description ' + psQuote('ImoDeus next local Facebook publication') + ' -Force | Out-Null',
    ].join('; ');
    await runPowerShell(script);
  }

  async function getPowerSource() {
    if (process.platform !== 'win32') return 'unknown';
    try {
      const result = await runPowerShell("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString()");
      const value = result.stdout.trim().toLowerCase();
      if (value === 'online') return 'ac';
      if (value === 'offline') return 'battery';
    } catch {
      // Report unknown and avoid blocking desktop operation.
    }
    return 'unknown';
  }

  async function wakeTimersEnabled() {
    if (process.platform !== 'win32') return null;
    try {
      const result = await runProcess(windowsExecutable('powercfg.exe'), ['/query', 'SCHEME_CURRENT', 'SUB_SLEEP', 'RTCWAKE']);
      return /Current AC Power Setting Index:\s*0x00000001/i.test(result.stdout);
    } catch {
      return null;
    }
  }

  function profilePath(connectionId) {
    return path.join(profilesDir, safeConnectionId(connectionId));
  }

  async function reportConnection(connectionId, body) {
    return deviceRequest('/api/marketing/facebook-local/runner/connections/' + safeConnectionId(connectionId), body);
  }

  async function processCommands(commands) {
    for (const command of commands || []) {
      if (command.type !== 'delete_profile') continue;
      const connectionId = safeConnectionId(command.connectionId);
      if (activeWorker?.claim.connectionId === connectionId) {
        void terminateWorker(activeWorker, 'Contul Facebook a fost deconectat.');
        continue; // Delete the profile on a later heartbeat, after the browser exits.
      }
      if (connectingProcess) continue;
      await fs.rm(profilePath(connectionId), { recursive: true, force: true });
      await reportConnection(connectionId, { status: 'disconnected', profileDeleted: true });
    }
  }

  async function heartbeat() {
    if (heartbeatPromise) return heartbeatPromise;
    heartbeatPromise = sendHeartbeat().finally(() => { heartbeatPromise = null; });
    return heartbeatPromise;
  }

  async function sendHeartbeat() {
    const worker = activeWorker;
    const powerSource = await getPowerSource();
    const payload = await deviceRequest('/api/marketing/facebook-local/runner/heartbeat', {
      appVersion: app.getVersion(),
      powerSource,
      wakeTimersEnabled: await wakeTimersEnabled(),
      nextWakeAt,
      lastError,
      activeJobId: worker?.claim.jobId || null,
      activeLeaseToken: worker?.claim.leaseToken || null,
      heartbeatIntervalMs: worker || queueHasWork ? HEARTBEAT_MS : IDLE_HEARTBEAT_MS,
    });
    lastSeenAt = new Date().toISOString();
    queueHasWork = Boolean(activeWorker || payload.dueCount > 0
      || (payload.nextScheduledAt && Date.parse(payload.nextScheduledAt) - Date.now() <= NEAR_JOB_MS));
    scheduleMonitor();
    if (worker && activeWorker === worker && payload.stopActiveWorker === true) {
      void terminateWorker(worker, 'Jobul a fost anulat sau nu mai apartine acestui proces.');
    }
    await processCommands(payload.commands);
    return { ...payload, powerSource };
  }

  async function progress(claim, update) {
    return deviceRequest('/api/marketing/facebook-local/runner/progress', {
      jobId: claim.jobId,
      leaseToken: claim.leaseToken,
      ...update,
    });
  }

  function workerEnvironment() {
    const bundledBrowsers = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'playwright-core', '.local-browsers')
      : path.join(process.cwd(), 'node_modules', 'playwright-core', '.local-browsers');
    return { ...process.env, ELECTRON_RUN_AS_NODE: '1', PLAYWRIGHT_BROWSERS_PATH: bundledBrowsers };
  }

  async function runWorker(claim) {
    await fs.mkdir(jobsDir, { recursive: true });
    await fs.mkdir(profilesDir, { recursive: true });
    const claimPath = path.join(jobsDir, claim.jobId + '-' + claim.groupIndex + '.json');
    await fs.writeFile(claimPath, JSON.stringify(claim, null, 2) + '\n', 'utf8');
    const workerPath = path.join(__dirname, 'automation', 'facebook-local-worker.mjs');
    let result = null;
    let submissionStarted = false;
    let progressChain = Promise.resolve();
    let progressError = null;
    let worker = null;
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [
          workerPath,
          '--claim-file', claimPath,
          '--profile-dir', profilePath(claim.connectionId),
        ], {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
          env: workerEnvironment(),
        });
        worker = { child, claim, exited: false, terminating: false, reason: null };
        activeWorker = worker;
        scheduleMonitor();
        const deadline = Date.now() + GROUP_TIMEOUT_MS;
        let cleanupDeadline = Infinity;
        const watchdog = setInterval(() => {
          if (worker.reason || Date.now() >= Math.min(deadline, cleanupDeadline)) {
            void terminateWorker(worker, 'Limita de timp pentru grup a fost depasita.');
          }
        }, 1_000);
        const finish = () => {
          worker.exited = true;
          clearInterval(watchdog);
          if (activeWorker === worker) activeWorker = null;
        };
        let stderr = '';
        let buffer = '';
        child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
        child.stdout.on('data', (chunk) => {
          buffer += chunk.toString();
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';
          for (const line of lines) {
            try {
              const event = JSON.parse(line);
              if (event.type === 'submitting' && !submissionStarted) {
                submissionStarted = true;
                // The browser may click only after the server records the fence.
                progressChain = progress(claim, { action: 'submitting' }).then(() => {
                  if (!worker.reason && !worker.exited && child.connected) {
                    child.send({ type: 'submission-authorized' }, (error) => {
                      if (error) void terminateWorker(worker, 'Confirmarea publicarii nu a ajuns la proces.');
                    });
                  }
                }).catch((error) => {
                  progressError = error;
                  void terminateWorker(worker, 'Serverul nu a autorizat publicarea.');
                });
              }
              if (event.type === 'result' && !result) { result = event; cleanupDeadline = Date.now() + 15_000; }
            } catch {
              // Ignore non-protocol browser diagnostics.
            }
          }
        });
        child.on('error', (error) => {
          if (!child.pid) { finish(); reject(error); }
          else void terminateWorker(worker, error.message);
        });
        child.on('exit', (code) => {
          finish();
          if (code === 0 || result || worker.reason) resolve();
          else reject(new Error(stderr.trim().slice(-2000) || 'Facebook worker stopped unexpectedly.'));
        });
      });
      await progressChain;
      if (progressError) throw progressError;
      if (result) {
        await progress(claim, {
          action: result.action,
          code: result.code || null,
          message: result.message || null,
          currentUrl: result.currentUrl || null,
        });
      } else {
        await progress(claim, { action: 'failed', code: worker?.reason ? 'WORKER_STOPPED' : 'WORKER_NO_RESULT', message: worker?.reason || 'Runnerul local nu a returnat un rezultat.' });
      }
    } catch (error) {
      await progressChain;
      if (!progressError) {
        await progress(claim, {
          action: 'failed',
          code: 'WORKER_CRASH',
          message: error instanceof Error ? error.message : String(error),
        }).catch(() => undefined);
      }
      throw error;
    } finally {
      await fs.rm(claimPath, { force: true }).catch(() => undefined);
    }
  }

  async function claimNext() {
    try {
      const payload = await deviceRequest('/api/marketing/facebook-local/runner/claim');
      return payload.claim || null;
    } catch (error) {
      if (error.status === 409 && error.payload?.jobId && error.payload?.leaseToken) {
        const synthetic = {
          jobId: error.payload.jobId,
          leaseToken: error.payload.leaseToken,
        };
        await progress(synthetic, {
          action: error.payload.code === 'NEEDS_REAUTHENTICATION' ? 'needs_reauthentication' : 'failed',
          code: error.payload.code || 'CLAIM_INVALID',
          message: error.message,
        }).catch(() => undefined);
        return null;
      }
      throw error;
    }
  }

  function startBlocker() {
    if (blockerId === null) blockerId = powerSaveBlocker.start('prevent-app-suspension');
  }

  function stopBlocker() {
    if (blockerId !== null && powerSaveBlocker.isStarted(blockerId)) powerSaveBlocker.stop(blockerId);
    blockerId = null;
  }

  async function maybeHibernate() {
    if (!/^(daily-sync|scheduled-job)$/.test(String(launchReason || ''))) return;
    if (powerMonitor.getSystemIdleTime() < IDLE_BEFORE_SLEEP_SECONDS) return;
    const powerSource = await getPowerSource();
    if (powerSource !== 'ac') return;
    await runProcess(windowsExecutable('shutdown.exe'), ['/h']).catch(() => undefined);
  }

  function scheduleReturnToSleep() {
    clearTimeout(sleepTimer);
    sleepTimer = setTimeout(() => {
      if (!running && powerMonitor.getSystemIdleTime() >= IDLE_BEFORE_SLEEP_SECONDS) {
        void maybeHibernate();
      }
    }, 120_000);
  }

  function scheduleNearJob(nextScheduledAt) {
    clearTimeout(nearJobTimer);
    nearJobTimer = null;
    if (!nextScheduledAt) return;
    const waitMs = new Date(nextScheduledAt).getTime() - Date.now();
    nearJobTimer = setTimeout(() => void syncNow('scheduled-job'), Math.min(2_147_483_647, Math.max(1_000, waitMs + 250)));
  }

  async function performSync(reason) {
    if (!config || stopped) return status();
    running = true;
    lastError = null;
    emitStatus();
    startBlocker();
    try {
      let state = await heartbeat();
      if (connectingProcess) {
        await heartbeat();
        return status();
      }
      if (state.powerSource === 'battery') {
        await configureNextWake(state.nextScheduledAt || null);
        scheduleNearJob(state.nextScheduledAt || null);
        lastError = 'Laptopul este pe baterie; joburile asteapta alimentarea la priza.';
        return status();
      }
      while (!stopped) {
        const claim = await claimNext();
        if (claim) {
          await runWorker(claim);
          state = await heartbeat();
          continue;
        }
        state = await heartbeat();
        const waitMs = state.nextScheduledAt ? new Date(state.nextScheduledAt).getTime() - Date.now() : Infinity;
        if (waitMs > 0 && waitMs <= NEAR_JOB_MS) {
          await delay(Math.max(1_000, waitMs + 250));
          continue;
        }
        await configureNextWake(state.nextScheduledAt || null);
        scheduleNearJob(state.nextScheduledAt || null);
        break;
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    } finally {
      running = false;
      stopBlocker();
      emitStatus();
      scheduleReturnToSleep();
    }
    return status();
  }

  function syncNow(reason = 'manual') {
    if (!config) return Promise.resolve(status());
    if (!syncPromise) {
      queueWakePending = false;
      syncPromise = performSync(reason).finally(() => {
        syncPromise = null;
        if (queueWakePending && !stopped) void syncNow('pending-queue-notification');
      });
    }
    return syncPromise;
  }

  async function pair({ idToken, apiBase, deviceName }) {
    const origin = new URL(apiBase).origin;
    const existingId = config?.deviceId || crypto.randomUUID().replace(/-/g, '');
    const response = await fetch(origin + '/api/marketing/facebook-local/devices', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: existingId,
        name: deviceName || os.hostname(),
        appVersion: app.getVersion(),
      }),
      signal: AbortSignal.timeout(70_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || 'Laptopul nu a putut fi activat.');
    await saveConfig({
      deviceId: payload.device.id,
      agencyId: payload.device.agencyId,
      ownerUid: payload.device.ownerUid,
      apiBase: origin,
      deviceToken: payload.deviceToken,
    });
    await configureDailyWake();
    startQueueEvents();
    scheduleMonitor();
    void syncNow('paired');
    emitStatus();
    return status();
  }

  async function openConnection(connectionId) {
    if (!config) throw new Error('Activeaza mai intai runnerul local pe acest laptop.');
    if (connectingProcess) throw new Error('O alta fereastra de conectare Facebook este deja deschisa.');
    if (syncPromise) await syncPromise;
    if (running) throw new Error('Asteapta finalizarea publicarii Facebook curente.');
    const id = safeConnectionId(connectionId);
    await fs.mkdir(profilesDir, { recursive: true });
    await reportConnection(id, { status: 'connecting', lastError: null });
    const workerPath = path.join(__dirname, 'automation', 'facebook-local-connect.mjs');
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [
        workerPath,
        '--profile-dir', profilePath(id),
      ], {
        windowsHide: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: workerEnvironment(),
      });
      connectingProcess = child;
      let buffer = '';
      let settled = false;
      child.stdout.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          try {
            const event = JSON.parse(line);
            if (event.type === 'connected' && !settled) {
              settled = true;
              void reportConnection(id, {
                status: 'connected',
                facebookUserId: event.facebookUserId,
                displayName: event.displayName,
                currentUrl: event.currentUrl,
                lastError: null,
              }).then(() => resolve({ connected: true })).catch(reject);
            }
          } catch {
            // Ignore browser diagnostics.
          }
        }
      });
      child.on('error', (error) => {
        if (!settled) {
          settled = true;
          reject(error);
        }
      });
      child.on('exit', (code) => {
        connectingProcess = null;
        if (!settled) {
          settled = true;
          const message = code === 0 ? 'Conectarea Facebook nu a fost finalizata.' : 'Fereastra Facebook a fost inchisa.';
          void reportConnection(id, { status: 'error', lastError: message }).catch(() => undefined);
          reject(new Error(message));
        }
      });
    });
  }

  async function init() {
    config = await readConfig();
    emitStatus();
    if (!config) return status();
    await configureDailyWake().catch((error) => { lastError = error.message; });
    startQueueEvents();
    scheduleMonitor();
    powerMonitor.on('resume', () => void syncNow('resume'));
    powerMonitor.on('on-ac', () => void syncNow('on-ac'));
    void syncNow('startup');
    return status();
  }

  function shouldKeepAlive() {
    return Boolean(config);
  }

  async function stop() {
    stopped = true;
    clearTimeout(heartbeatTimer);
    stopQueueEvents?.();
    clearTimeout(nearJobTimer);
    clearTimeout(sleepTimer);
    connectingProcess?.kill();
    await terminateWorker(activeWorker, 'Aplicatia se inchide.');
    stopBlocker();
  }

  return {
    init,
    pair,
    syncNow,
    openConnection,
    getStatus: status,
    shouldKeepAlive,
    stop,
  };
}

module.exports = { createFacebookLocalRunner };

