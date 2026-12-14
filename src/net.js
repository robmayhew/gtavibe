// Thin WebSocket wrapper: JSON text frames, one object per message with a `t` field.

export class Net {
  constructor(url, { onOpen, onMessage, onClose }) {
    this.closedByUs = false;
    this.ws = new WebSocket(url);
    this.ws.onopen = () => onOpen?.();
    this.ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m && typeof m.t === 'string') onMessage(m);
    };
    this.ws.onclose = (e) => {
      if (!this.closedByUs) onClose?.(e);
    };
    this.ws.onerror = () => {};
  }

  get open() {
    return this.ws.readyState === WebSocket.OPEN;
  }

  send(m) {
    if (this.open) this.ws.send(JSON.stringify(m));
  }

  close() {
    this.closedByUs = true;
    this.ws.close();
  }
}
