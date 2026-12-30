/* Lightweight resilient WebSocket client for Cloudflare Durable Objects & Node fallback */
(function () {
  'use strict';

  class RoomSocket {
    constructor({ room, role, token }) {
      this.room = String(room || '').trim().toUpperCase();
      this.role = role === 'host' ? 'host' : 'player';
      this.token = token || '';
      this.ws = null;
      this.closedByUser = false;
      this.everOpened = false;
      this.retryCount = 0;
      this.retryTimer = null;
      this.pingTimer = null;
      this.reqSeq = 1;
      this.pendingAcks = new Map();
      this.listeners = new Map();

      this._onVisibility = () => {
        if (!this.closedByUser && document.visibilityState === 'visible') {
          if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
            this.connect();
          }
        }
      };
      this._onOnline = () => {
        if (!this.closedByUser && (!this.ws || this.ws.readyState === WebSocket.CLOSED)) {
          this.connect();
        }
      };
      document.addEventListener('visibilitychange', this._onVisibility);
      window.addEventListener('online', this._onOnline);

      this.connect();
    }

    on(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
      return this;
    }

    emitLocal(type, data) {
      const set = this.listeners.get(type);
      if (!set) return;
      for (const fn of set) {
        try {
          fn(data);
        } catch (err) {
          console.error(err);
        }
      }
    }

    buildUrl() {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        room: this.room,
        role: this.role
      });
      if (this.token) qs.set('token', this.token);
      return `${proto}//${window.location.host}/ws?${qs.toString()}`;
    }

    connect() {
      if (this.closedByUser) return;
      if (this.retryTimer) {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
      }
      if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
        return;
      }

      const ws = new WebSocket(this.buildUrl());
      this.ws = ws;

      ws.addEventListener('open', () => {
        if (this.ws !== ws) return;
        const isReconnect = this.everOpened;
        this.everOpened = true;
        this.retryCount = 0;
        this.startPing();
        this.emitLocal('_open', { isReconnect });
      });

      ws.addEventListener('message', (ev) => {
        if (this.ws !== ws) return;
        if (ev.data === 'pong') return;
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === 'ack' && msg.reqId && this.pendingAcks.has(msg.reqId)) {
          const entry = this.pendingAcks.get(msg.reqId);
          clearTimeout(entry.timer);
          this.pendingAcks.delete(msg.reqId);
          entry.cb(msg.data);
          return;
        }
        this.emitLocal(msg.type, msg.data);
      });

      ws.addEventListener('close', (ev) => {
        if (this.ws !== ws) return;
        this.stopPing();
        for (const [id, entry] of this.pendingAcks.entries()) {
          clearTimeout(entry.timer);
          entry.cb({ ok: false, error: 'Connexion interrompue.' });
          this.pendingAcks.delete(id);
        }
        if (this.closedByUser) return;

        if (!this.everOpened) {
          // Initial handshake rejected (e.g., 404 room not found or 403 invalid host token)
          this.emitLocal('_connect_error', { code: ev.code });
          return;
        }

        this.emitLocal('_close', { code: ev.code });
        const delay = Math.min(4000, 700 * Math.pow(1.6, this.retryCount++));
        this.retryTimer = setTimeout(() => this.connect(), delay);
      });

      ws.addEventListener('error', () => {
        // close event will follow and handle state
      });
    }

    startPing() {
      this.stopPing();
      this.pingTimer = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try {
            this.ws.send('ping');
          } catch {
            // ignore
          }
        }
      }, 20000);
    }

    stopPing() {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
    }

    send(type, payload, cb) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        if (typeof cb === 'function') cb({ ok: false, error: 'Connexion en cours…' });
        return;
      }
      const msg = { type, payload: payload || {} };
      if (typeof cb === 'function') {
        const reqId = `r${this.reqSeq++}`;
        msg.reqId = reqId;
        const timer = setTimeout(() => {
          if (this.pendingAcks.has(reqId)) {
            this.pendingAcks.delete(reqId);
            cb({ ok: false, error: 'Délai dépassé.' });
          }
        }, 10000);
        this.pendingAcks.set(reqId, { cb, timer });
      }
      try {
        this.ws.send(JSON.stringify(msg));
      } catch {
        if (typeof cb === 'function') cb({ ok: false, error: 'Échec d’envoi.' });
      }
    }

    close() {
      this.closedByUser = true;
      this.stopPing();
      if (this.retryTimer) clearTimeout(this.retryTimer);
      document.removeEventListener('visibilitychange', this._onVisibility);
      window.removeEventListener('online', this._onOnline);
      if (this.ws) {
        try {
          this.ws.close(1000, 'client_closed');
        } catch {
          // ignore
        }
      }
      this.ws = null;
    }
  }

  window.RoomSocket = RoomSocket;
})();
