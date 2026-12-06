// The waiter's voice: Kokoro on our server (see app/t/[qr]/voice/route.ts), streamed one sentence at a time.
// Falls back to the browser's built-in voice if the server voice is unavailable.
// ponytail: Kokoro voices are English. Dictation listens in English too, so spoken replies are English;
// add a per-language voice when the waiter takes other languages by voice.

let ctx: AudioContext | null = null;
let request: AbortController | null = null;
let playAt = 0;
let playing: AudioBufferSourceNode[] = [];

/** Call inside a tap: browsers only let a page play sound after the guest touches it. */
export function unlockAudio() {
  ctx ??= new AudioContext();
  void ctx.resume();
}

/** Loads the voice on the server ahead of the first reply, e.g. when the guest starts talking. */
export function warmUpVoice(qr: string) {
  void fetch(`/t/${qr}/voice`, {method: 'POST', body: '{}'}).catch(() => {});
}

/** Reads a reply aloud. */
export async function speak(qr: string, text: string) {
  stopSpeaking();
  if (!ctx) return browserSpeak(text);
  const abort = (request = new AbortController());
  let played = 0;
  try {
    const res = await fetch(`/t/${qr}/voice`, {method: 'POST', body: JSON.stringify({text}), signal: abort.signal});
    if (!res.ok || !res.body) throw new Error(`voice ${res.status}`);
    // Frames: uint32 little-endian byte length, then one WAV per sentence.
    const reader = res.body.getReader();
    let buf = new Uint8Array(0);
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      buf = concat(buf, value);
      while (buf.length >= 4) {
        const size = new DataView(buf.buffer, buf.byteOffset).getUint32(0, true);
        if (buf.length < 4 + size) break;
        const wav = buf.slice(4, 4 + size);
        buf = buf.slice(4 + size);
        const audio = await ctx.decodeAudioData(wav.buffer);
        if (abort.signal.aborted) return;
        play(ctx, audio);
        played++;
      }
    }
  } catch (err) {
    if (abort.signal.aborted) return;
    console.error('waiter voice failed', err);
    if (played === 0) browserSpeak(text);
  }
}

function concat(a: Uint8Array, b: Uint8Array) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

function play(ctx: AudioContext, buffer: AudioBuffer) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  playAt = Math.max(playAt, ctx.currentTime);
  source.start(playAt); // queue sentences back to back
  playAt += buffer.duration;
  playing.push(source);
}

function browserSpeak(text: string) {
  if ('speechSynthesis' in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

/** Silences the waiter, e.g. when the guest starts talking. */
export function stopSpeaking() {
  request?.abort(); // the server stops making the rest
  request = null;
  playing.forEach(s => s.stop());
  playing = [];
  playAt = 0;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}
