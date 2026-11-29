'use strict';
/* Direct ASR/LLM/TTS three-service upstream adapter (r253).
 *
 * Unlike `upstream-openai.js` (one OpenAI-compatible base URL + one key for all
 * three segments), this adapter takes an INDEPENDENT url + credential per
 * segment: an ASR service, an OpenAI-compatible chat service, and a TTS
 * service. No real provider wire contract is assumed: the exact request bodies
 * are adaptation assumptions validated only against local fake endpoints
 * (see docs/voice-gateway-protocol.md section 8.1.11).
 *
 * Zero new npm dependencies: Node 18+ global fetch / FormData / Blob /
 * AbortController. Same surface as MockUpstream / OpenAICompatibleUpstream:
 *   start(session)     begin a turn; emits state=thinking
 *   sendAudio(pcm)     accumulate one 3840-byte uplink frame (16 kHz stereo s16le)
 *   sendText?(text)    optional device text input, folded into the chat user message
 *   stop()             advisory round finalize; idempotent, never calls session.close().
 *                      r116/r114 semantics are preserved verbatim: once the pipe
 *                      is started, stop() also aborts an active chat SSE read,
 *                      in-flight TTS requests and the streaming ASR socket,
 *                      discards unstarted sentences and keeps already-sent audio.
 *
 * Turn finalize decision (evidence from server.js + protocol v1, same as
 * upstream-openai.js header):
 *   - server.js calls stop() from _stopUpstream() on the `end` control frame,
 *     on session close and on fatal error. stop() is the "finalize this turn"
 *     hook and downstream text/audio may continue afterwards.
 *   - Therefore stop() starts the one-shot pipe ONLY when (a) it has not
 *     already started, (b) the session is still open and (c) audio was captured.
 *   - Because stop() must not close the socket and may fire with no audio, a
 *     silence timer (reset on each uplink frame) is the fallback for devices
 *     that stream but never send `end`.
 *
 * Error discipline: 30 s AbortController timeout per segment, at most one retry
 * (1 s gap) for transient faults, then state=idle + error. No retry storm. */

const { createSentenceSplitter } = require('./sentence-splitter');
const { createAsrStream } = require('./asr-stream');
const {
  FORMAT, UPLINK_BYTES, pcm16StereoToWav, chunkPcm
} = require('./upstream-openai');

const ascii = (s) => String(s == null ? '' : s).replace(/[^\x20-\x7e]/g, '?');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE_STATUS = (s) => s === 429 || s >= 500;

class DirectUpstream {
  constructor(opts = {}) {
    /* ASR: one-shot REST endpoint plus an optional streaming WS endpoint.
     * A separate config flag is intentionally NOT used: the two gates are a
     * configured asrStreamUrl and the device hello.caps opt-in (r253). */
    this.asrUrl = opts.asrUrl || '';
    this.asrKey = opts.asrKey || '';
    this.asrModel = opts.asrModel || '';       /* empty => omit the model field */
    this.asrStreamUrl = opts.asrStreamUrl || '';
    this.transcriptFinalTimeoutMs = opts.transcriptFinalTimeoutMs == null
      ? 1500 : opts.transcriptFinalTimeoutMs;

    this.llmUrl = opts.llmUrl || '';            /* full chat/completions endpoint */
    this.llmKey = opts.llmKey || '';
    this.llmModel = opts.llmModel || 'gpt-4o-mini';

    this.ttsUrl = opts.ttsUrl || '';            /* full speech endpoint */
    this.ttsKey = opts.ttsKey || '';
    this.ttsModel = opts.ttsModel || '';       /* empty => omit the model field */

    this.systemPrompt = opts.systemPrompt ||
      'You are a concise voice assistant. Answer in short plain sentences.';
    this.timeoutMs = opts.timeoutMs == null ? 30000 : opts.timeoutMs;
    this.retryDelayMs = opts.retryDelayMs == null ? 1000 : opts.retryDelayMs;
    this.silenceTimeoutMs = opts.silenceTimeoutMs == null ? 3000 : opts.silenceTimeoutMs;

    this.session = null;
    this.deviceCaps = null;
    this.started = false;
    this.pipeStarted = false;
    this.stopped = false;
    this.parts = [];
    this.audioBytesIn = 0;
    this.audioFramesIn = 0;
    this.deviceText = '';
    this.silenceTimer = null;
    this._abort = null;             /* chat SSE read controller */
    this._chatStreaming = false;
    this._stopAborted = false;
    this._ttsAborts = new Set();    /* in-flight TTS controllers (chat + TTS concurrent) */
    this._ttsSplitter = null;
    this._pipeline = null;
    this._speaking = false;
    this._turnUserContent = '';

    this._asr = null;
    this._asrInterim = '';              /* bounded accumulation for timeout fallback */
    this._asrFinalText = null;          /* null = no final yet; '' is a valid final */
    this._asrFailed = false;
    this._asrResolveFinal = null;
    this._transcriptFinalSent = false;
  }

  /* ---- upstream interface ------------------------------------------------ */
  start(session) {
    this.session = session;
    this.deviceCaps = session.caps || null;   /* server.js fills from hello.caps */
    this.started = true;
    session.sendState('thinking');
    if (this._asrEnabled()) this._openAsr();
    this._armSilenceTimer();
  }

  sendAudio(pcm) {
    if (!this.started || this.pipeStarted) return;
    if (!Buffer.isBuffer(pcm) || pcm.length !== UPLINK_BYTES) return;
    this.parts.push(Buffer.from(pcm));
    this.audioBytesIn += pcm.length;
    this.audioFramesIn++;
    if (this._asr && !this._asrFailed && !this._stopAborted) this._asr.sendAudio(pcm);
    this._armSilenceTimer();
  }

  sendText(text) { this.deviceText = String(text == null ? '' : text); }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this._clearSilenceTimer();
    if (this.pipeStarted) {
      /* stop() arriving after the pipe started (silence timer / `end`) aborts
       * the chat SSE read, in-flight TTS requests and the ASR WS. Unstarted
       * sentences are dropped; already-sent audio stays. Emitted deltas are
       * sealed by _chatStream and _finalize performs the clean close. */
      this._stopAborted = true;
      if (this._asr) this._asr.abort();
      if (this._asrResolveFinal) { const r = this._asrResolveFinal; this._asrResolveFinal = null; r(null); }
      if (this._chatStreaming && this._abort) {
        try { this._abort.abort(); } catch (_) { /* ignore */ }
      }
      for (const ctrl of this._ttsAborts) {
        try { ctrl.abort(); } catch (_) { /* ignore */ }
      }
      const p = this._pipeline;
      if (p) p.queue.length = 0;
      return;
    }
    /* Device-close and fatal-error paths also call stop(); the socket is gone,
     * so do not start a response there. */
    if (!this.session || typeof this.session.isOpen !== 'function' || !this.session.isOpen()) return;
    if (this.audioFramesIn === 0) {
      this.session.sendState('idle');
      return;
    }
    this._finalize();
  }

  /* ---- timers ------------------------------------------------------------ */
  _armSilenceTimer() {
    this._clearSilenceTimer();
    if (this.pipeStarted || this.stopped) return;
    const self = this;
    this.silenceTimer = setTimeout(() => {
      self.silenceTimer = null;
      if (self.pipeStarted || self.stopped) return;
      if (self.audioFramesIn === 0) return;
      if (self.session && typeof self.session.isOpen === 'function' && !self.session.isOpen()) return;
      self._finalize();
    }, this.silenceTimeoutMs);
    if (this.silenceTimer.unref) this.silenceTimer.unref();
  }

  _clearSilenceTimer() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  /* ---- optional streaming transcription ---------------------------------- */
  _asrEnabled() {
    return !!this.asrStreamUrl &&
      !!(this.deviceCaps && this.deviceCaps.streamTranscript === true);
  }

  _openAsr() {
    const self = this;
    const asr = createAsrStream({
      url: this.asrStreamUrl,
      headers: this.asrKey ? { Authorization: 'Bearer ' + this.asrKey } : {},
      onInterim(text) {
        if (!text || self._stopAborted || !self._alive()) return;
        if (self._asrInterim.length < 2000) self._asrInterim += text;
        self.session.sendTranscriptDelta(text, false);
      },
      onFinal(text) {
        self._asrFinalText = String(text == null ? '' : text);
        if (self._asrResolveFinal) {
          const r = self._asrResolveFinal; self._asrResolveFinal = null;
          r(self._asrFinalText);
        }
      },
      onError(err) {
        self._asrFailed = true;
        self._log('direct.asr.error', ascii(err && err.message));
        if (self._asrResolveFinal) {
          const r = self._asrResolveFinal; self._asrResolveFinal = null;
          r(null);                       /* null => one-shot REST fallback */
        }
      }
    });
    this._asr = asr;
    asr.ready.catch((err) => {
      self._asrFailed = true;
      self._log('direct.asr.handshake', ascii(err && err.message));
      if (self._asrResolveFinal) {
        const r = self._asrResolveFinal; self._asrResolveFinal = null;
        r(null);
      }
    });
  }

  _awaitAsrTranscript() {
    const self = this;
    if (!this._asr) return Promise.resolve(null);
    if (this._asrFinalText !== null) {
      const t = this._asrFinalText; this._asr.close(); return Promise.resolve(t);
    }
    if (this._asrFailed || this._stopAborted) {
      this._asr.close(); return Promise.resolve(null);
    }
    try { this._asr.commit(); }
    catch (e) { this._log('direct.asr.commit.error', ascii(e && e.message)); }
    return new Promise((resolve) => {
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        self._asrResolveFinal = null;
        if (self._asr) self._asr.close();
        resolve(value);
      };
      self._asrResolveFinal = finish;
      const timer = setTimeout(() => {
        self._log('direct.asr.final.timeout', 'using accumulated interim');
        finish(self._asrInterim);
      }, self.transcriptFinalTimeoutMs);
      if (timer.unref) timer.unref();
    });
  }

  _emitTranscriptFinal(text) {
    if (this._transcriptFinalSent) return false;
    this._transcriptFinalSent = true;
    const s = this.session;
    if (!s || typeof s.sendTranscriptDelta !== 'function' || !this._alive()) return false;
    s.sendTranscriptDelta(String(text == null ? '' : text), true);
    return true;
  }

  /* ---- HTTP plumbing ----------------------------------------------------- */
  async _request(stage, url, options, kind) {
    const ctrl = new AbortController();
    if (stage === 'tts') this._ttsAborts.add(ctrl);
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, Object.assign({ signal: ctrl.signal }, options));
      if (!res.ok) {
        let body = '';
        try { body = (await res.text()).slice(0, 512); } catch (_) { /* ignore */ }
        const e = new Error(stage + ' HTTP ' + res.status + (body ? ': ' + ascii(body) : ''));
        e.status = res.status;
        e.retryable = RETRYABLE_STATUS(res.status);
        throw e;
      }
      if (kind === 'json') return await res.json();
      if (kind === 'buffer') return Buffer.from(await res.arrayBuffer());
      return res;
    } catch (e) {
      if (e && (e.name === 'AbortError' || e.code === 'ABORT_ERR')) {
        const te = new Error(stage + ' timeout after ' + this.timeoutMs + 'ms');
        te.timeout = true;
        te.retryable = true;
        throw te;
      }
      if (e && typeof e.retryable === 'boolean') throw e;
      const ne = new Error(stage + ' network error: ' + ascii(e && e.message));
      ne.network = true;
      ne.retryable = true;
      throw ne;
    } finally {
      clearTimeout(timer);
      if (stage === 'tts') this._ttsAborts.delete(ctrl);
    }
  }

  async _withRetry(stage, fn) {
    let last = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return await fn(); }
      catch (e) {
        last = e;
        if (!e || !e.retryable || attempt === 1 || this._stopAborted) break;
        if (this.session && typeof this.session.log === 'function') {
          this.session.log('direct.retry', stage, 'attempt=2');
        }
        await sleep(this.retryDelayMs);
      }
    }
    throw last;
  }

  /* ---- three segments ---------------------------------------------------- */
  async _transcribe(wav) {
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'audio.wav');
    if (this.asrModel) form.append('model', this.asrModel);
    const headers = this.asrKey ? { Authorization: 'Bearer ' + this.asrKey } : {};
    const data = await this._request('asr', this.asrUrl, {
      method: 'POST', headers, body: form
    }, 'json');
    return data && typeof data.text === 'string' ? data.text.trim() : '';
  }

  async _chatStream(transcript, sink) {
    const parts = [];
    if (transcript) parts.push(transcript);
    if (this.deviceText) parts.push(this.deviceText);
    const userContent = parts.join('\n') || '(no input)';
    this._turnUserContent = userContent;
    const session = this.session;
    const messages = [{ role: 'system', content: this.systemPrompt }];
    if (session && typeof session.historyEnabled === 'function' &&
        session.historyEnabled() && typeof session.historyMessages === 'function') {
      const prior = session.historyMessages();
      if (Array.isArray(prior)) {
        for (const m of prior) messages.push(m);
      }
    }
    messages.push({ role: 'user', content: userContent });
    const body = { model: this.llmModel, messages, stream: true };
    const ctrl = new AbortController();
    this._abort = ctrl;
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    const alive = () => !!(session &&
      (typeof session.isOpen !== 'function' || session.isOpen()));
    let text = '';
    let emittedAny = false;
    let streaming = false;
    const seal = (note) => {
      if (sink && typeof sink.seal === 'function') sink.seal();
      if (emittedAny && alive()) session.sendTextDelta(note || '', true);
    };
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      };
      if (this.llmKey) headers.Authorization = 'Bearer ' + this.llmKey;
      const res = await fetch(this.llmUrl, {
        method: 'POST', signal: ctrl.signal, headers, body: JSON.stringify(body)
      });
      if (!res.ok) {
        let rbody = '';
        try { rbody = (await res.text()).slice(0, 512); } catch (_) { /* ignore */ }
        const e = new Error('chat HTTP ' + res.status + (rbody ? ': ' + ascii(rbody) : ''));
        e.status = res.status;
        e.retryable = RETRYABLE_STATUS(res.status);
        throw e;
      }
      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      if (ct.indexOf('text/event-stream') < 0) {
        const e = new Error('chat expected text/event-stream, got ' + ascii(ct));
        e.status = 415;
        e.retryable = false;
        throw e;
      }
      streaming = true;
      this._chatStreaming = true;

      const decoder = new TextDecoder('utf-8');
      let buf = '';
      let dataLines = [];
      let done = false;
      const dispatch = (data) => {
        if (data === '[DONE]') return true;
        let chunk;
        try { chunk = JSON.parse(data); } catch (_) { return false; }
        const content = chunk && chunk.choices && chunk.choices[0] &&
          chunk.choices[0].delta && chunk.choices[0].delta.content;
        if (typeof content === 'string' && content.length) {
          if (!alive()) return false;
          session.sendTextDelta(content, false);
          emittedAny = true;
          text += content;
          if (sink && typeof sink.feed === 'function') sink.feed(content);
        }
        return false;
      };
      for await (const raw of res.body) {
        if (this._stopAborted || done) break;
        buf += decoder.decode(raw, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          let line = buf.slice(0, nl);
          buf = buf.slice(nl + 1);
          if (line.endsWith('\r')) line = line.slice(0, -1);
          if (line === '') {
            if (dataLines.length) {
              const payload = dataLines.join('\n');
              dataLines = [];
              if (dispatch(payload)) { done = true; break; }
            }
            continue;
          }
          if (line.charAt(0) === ':') continue;
          const colon = line.indexOf(':');
          const field = colon < 0 ? line : line.slice(0, colon);
          let value = colon < 0 ? '' : line.slice(colon + 1);
          if (value.charAt(0) === ' ') value = value.slice(1);
          if (field === 'data') dataLines.push(value);
        }
      }
      if (!done && !this._stopAborted && dataLines.length) {
        done = dispatch(dataLines.join('\n'));
      }
      if (this._stopAborted) {
        seal('');
        const se = new Error('chat SSE aborted by stop');
        se.stoppedByUser = true;
        throw se;
      }
      if (sink && typeof sink.seal === 'function') sink.seal();
      if (alive()) session.sendTextDelta('', true);
      return text;
    } catch (e) {
      if (this._stopAborted) {
        seal('');
        const se = new Error('chat SSE aborted by stop');
        se.stoppedByUser = true;
        throw se;
      }
      if (streaming) {
        seal(' (truncated)');
        const be = new Error('chat SSE interrupted: ' + ascii(e && e.message));
        be.streamBreak = true;
        be.retryable = false;
        be.network = false;
        be.timeout = false;
        throw be;
      }
      if (e && (e.name === 'AbortError' || e.code === 'ABORT_ERR')) {
        const te = new Error('chat timeout after ' + this.timeoutMs + 'ms');
        te.timeout = true;
        te.retryable = true;
        throw te;
      }
      if (e && typeof e.retryable === 'boolean') throw e;
      const ne = new Error('chat network error: ' + ascii(e && e.message));
      ne.network = true;
      ne.retryable = true;
      throw ne;
    } finally {
      clearTimeout(timer);
      this._chatStreaming = false;
      if (this._abort === ctrl) this._abort = null;
    }
  }

  /* Direct TTS assumption: the endpoint returns raw 16 kHz stereo s16le PCM,
   * i.e. already in the gateway downlink format (no resampling, unlike the
   * OpenAI path's 24 kHz mono). See docs 8.1.11. */
  async _speak(text) {
    const body = { text: String(text) };
    if (this.ttsModel) body.model = this.ttsModel;
    const headers = { 'Content-Type': 'application/json' };
    if (this.ttsKey) headers.Authorization = 'Bearer ' + this.ttsKey;
    return this._request('tts', this.ttsUrl, {
      method: 'POST', headers, body: JSON.stringify(body)
    }, 'buffer');
  }

  /* ---- one full turn (chat SSE + serial sentence-TTS drain) -------------- */
  async _finalize() {
    if (this.pipeStarted) return;
    this.pipeStarted = true;
    this._clearSilenceTimer();
    const p = this._pipeline = {
      queue: [], draining: false, chatDone: false, sealed: false,
      total: 0, spoken: 0, failed: 0, lastTtsError: null,
      finished: false, resolve: null, promise: null
    };
    p.promise = new Promise((resolve) => { p.resolve = resolve; });
    this._speaking = false;

    const splitter = createSentenceSplitter((sentence) => {
      if (!sentence) return;
      p.queue.push(sentence);
      p.total++;
      this._drainTts();
    });
    this._ttsSplitter = splitter;

    let stopped = false;
    let fatalErr = null;
    let streamBreakErr = null;
    let assistantReply = null;
    try {
      const asrOn = this._asrEnabled();
      let transcript = null;
      if (asrOn) transcript = await this._awaitAsrTranscript();
      if (this._stopAborted) {
        stopped = true;
      } else {
        let asrErr = null;
        if (transcript === null) {
          /* one-shot REST fallback: no WS configured / no caps / stream broke. */
          try {
            const wav = pcm16StereoToWav(Buffer.concat(this.parts, this.audioBytesIn));
            transcript = await this._withRetry('asr', () => this._transcribe(wav));
          } catch (err) { asrErr = err; transcript = ''; }
        }
        if (asrOn) this._emitTranscriptFinal(transcript);
        if (asrErr) throw asrErr;
        if (this._alive()) {
          assistantReply = await this._withRetry('chat', () => this._chatStream(transcript || '', splitter));
        }
      }
    } catch (err) {
      if (err && err.stoppedByUser) stopped = true;
      else if (err && err.streamBreak) streamBreakErr = err;
      else fatalErr = err;
    } finally {
      if (!p.sealed) { p.sealed = true; splitter.seal(); }
      p.chatDone = true;
      this._finishTurn();
    }

    await p.promise;

    if (assistantReply != null && this.session &&
        typeof this.session.historyEnabled === 'function' &&
        this.session.historyEnabled() &&
        typeof this.session.recordTurn === 'function') {
      this.session.recordTurn(this._turnUserContent, assistantReply);
    }

    if (stopped || this._stopAborted) { this._cleanClose(); return; }
    if (fatalErr) { this._fail(fatalErr); return; }
    if (streamBreakErr) { this._fail(streamBreakErr); return; }
    if (p.total > 0 && p.spoken === 0 && p.failed === p.total) {
      this._fail(p.lastTtsError || new Error('all tts sentences failed'));
      return;
    }
    this._cleanClose();
  }

  _alive() {
    const s = this.session;
    return !!(s && (typeof s.isOpen !== 'function' || s.isOpen()));
  }

  _log(...parts) {
    const s = this.session;
    if (s && typeof s.log === 'function') s.log(...parts);
  }

  /* Serial TTS consumer: at most one TTS request in flight. Direct PCM is
   * already 16 kHz stereo, so it is framed and sent immediately. */
  _drainTts() {
    const p = this._pipeline;
    if (!p || p.draining || this._stopAborted) return;
    p.draining = true;
    const self = this;
    (async () => {
      try {
        while (p.queue.length) {
          if (self._stopAborted || !self._alive()) { p.queue.length = 0; break; }
          const sentence = p.queue.shift();
          let pcm;
          try {
            pcm = await self._withRetry('tts', () => self._speak(sentence));
          } catch (e) {
            p.failed++;
            p.lastTtsError = e;
            self._log('direct.tts.skip',
              'sentence=' + ascii(sentence).slice(0, 80), ascii(e && e.message).slice(0, 120));
            continue;
          }
          if (self._stopAborted || !self._alive()) { p.queue.length = 0; break; }
          if (!Buffer.isBuffer(pcm) || pcm.length === 0 || (pcm.length & 3)) { p.failed++; continue; }
          if (!self._speaking) {
            self._speaking = true;
            self.session.sendState('speaking');
          }
          for (const frame of chunkPcm(pcm)) {
            if (self._stopAborted || !self._alive()) { p.queue.length = 0; return; }
            self.session.sendAudio(FORMAT, frame);
          }
          p.spoken++;
        }
      } finally {
        p.draining = false;
        self._finishTurn();
      }
    })().catch((e) => {
      p.draining = false;
      self._log('direct.tts.drain.error', ascii(e && e.message).slice(0, 160));
      self._finishTurn();
    });
  }

  _finishTurn() {
    const p = this._pipeline;
    if (!p || p.finished || !p.chatDone || p.draining) return;
    p.finished = true;
    if (p.resolve) p.resolve();
  }

  _cleanClose() {
    const s = this.session;
    if (!s) return;
    if (typeof s.isOpen === 'function' && !s.isOpen()) return;
    s.sendState('idle');
    if (typeof s.close === 'function') s.close(1000, 'done');
  }

  _fail(err) {
    this._clearSilenceTimer();
    const session = this.session;
    if (!session) return;
    const fatal = !!(err && (err.retryable || err.network || err.timeout));
    const code = (err && (err.network || err.timeout)) ? 'upstream_closed' : 'upstream_error';
    const msg = ascii(err && err.message).slice(0, 200) || 'upstream failure';
    if (typeof session.log === 'function') {
      session.log('direct.error', code, msg, 'fatal=' + fatal);
    }
    if (typeof session.isOpen === 'function' && !session.isOpen()) return;
    session.sendState('idle');
    if (typeof session.sendError === 'function') session.sendError(code, msg, fatal);
    if (!fatal && typeof session.close === 'function') session.close(1000, 'done');
  }
}

module.exports = {
  FORMAT, UPLINK_BYTES,
  DirectUpstream, pcm16StereoToWav, chunkPcm
};
