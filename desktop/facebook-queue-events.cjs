// Runs in Electron's main process, including --background-runner (no window required).
function watchFacebookQueue({ url, headers, onQueue, onRevoked, onError }) {
  let stopped = false, controller = null, reconnectTimer = null, revision = '', retryMs = 1_000;
  async function connect() {
    if (stopped) return;
    const current = new AbortController();
    controller = current;
    let silenceTimer;
    const armTimeout = () => {
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => current.abort(), 75_000);
    };
    let reader;
    try {
      armTimeout();
      const response = await fetch(url, { headers: { ...headers(), Accept: 'text/event-stream', ...(revision ? { 'Last-Event-ID': revision } : {}) }, signal: current.signal });
      if (stopped) return;
      if ([401, 403].includes(response.status)) { stopped = true; onRevoked(); return; }
      if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('Canalul de notificari nu este disponibil.');
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!stopped) {
        const { value, done } = await reader.read();
        if (done || stopped) break;
        armTimeout(); retryMs = 1_000;
        buffer += decoder.decode(value, { stream: true });
        if (buffer.length > 16_384) throw new Error('Notificare prea mare.');
        let end;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2);
          const event = frame.match(/^event: (.+)$/m)?.[1];
          const id = frame.match(/^id: ([A-Za-z0-9-]{1,100})$/m)?.[1];
          if (event === 'revoked') { stopped = true; onRevoked(); break; }
          if (event === 'queue' && id && id !== revision) { revision = id; onQueue(); }
        }
      }
    } catch (error) {
      if (!stopped) onError?.(error);
    } finally {
      clearTimeout(silenceTimer);
      current.abort();
      if (reader) { void reader.cancel().catch(() => {}); }
      if (!stopped) {
        reconnectTimer = setTimeout(() => void connect(), retryMs);
        retryMs = Math.min(retryMs * 2, 60_000);
      }
    }
  }
  void connect();
  return () => { stopped = true; clearTimeout(reconnectTimer); controller?.abort(); };
}
module.exports = { watchFacebookQueue };
