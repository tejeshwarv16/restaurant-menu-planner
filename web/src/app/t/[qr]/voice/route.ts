import {KokoroTTS, TextSplitterStream} from 'kokoro-js';
import {isId} from '@/lib/api';

// The waiter's voice: Kokoro-82M (Apache-2.0) running on this server, so guests download nothing.
// The model (~90 MB) downloads from Hugging Face on first use and is cached on disk after that.
let tts: Promise<KokoroTTS> | null = null;
const loadTts = () =>
  (tts ??= KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {dtype: 'q8', device: 'cpu'}).catch(err => {
    tts = null; // try again on the next request
    throw err;
  }));

const MAX_CHARS = 600; // waiter replies are one to three short sentences

/**
 * POST {text} speaks a waiter reply. The response streams one WAV per sentence, each framed by its byte length
 * (uint32, little-endian), so the first sentence plays while the rest are made. POST {} only loads the model.
 * Public, like the waiter: input is bounded, but put rate limiting in front of it before you deploy.
 */
export async function POST(request: Request, {params}: RouteContext<'/t/[qr]/voice'>) {
  const {qr} = await params;
  const body: unknown = await request.json().catch(() => null);
  const text = body && typeof body === 'object' && 'text' in body ? body.text : undefined;
  if (!isId(qr) || (text !== undefined && (typeof text !== 'string' || text.length > MAX_CHARS))) {
    return Response.json({error: 'invalid request'}, {status: 422});
  }

  let model: KokoroTTS;
  try {
    model = await loadTts();
  } catch (err) {
    console.error('voice model failed to load', err);
    return Response.json({error: 'voice unavailable'}, {status: 503});
  }
  if (!text?.trim()) return new Response(null, {status: 204});

  // Our own closed splitter: given a plain string, kokoro-js 1.2.1 never closes its own and drops the last sentence.
  const sentences = new TextSplitterStream();
  sentences.push(text);
  sentences.close();
  const audio = model.stream(sentences, {voice: 'af_heart'});

  return new Response(
    new ReadableStream({
      async pull(controller) {
        try {
          const next = await audio.next();
          if (next.done || request.signal.aborted) return controller.close(); // guest stopped listening
          const wav = new Uint8Array(next.value.audio.toWav());
          const frame = new Uint8Array(4 + wav.length);
          new DataView(frame.buffer).setUint32(0, wav.length, true);
          frame.set(wav, 4);
          controller.enqueue(frame);
        } catch (err) {
          console.error('voice failed', err);
          controller.error(err);
        }
      },
      cancel: () => void audio.return(undefined),
    }),
    {headers: {'content-type': 'application/octet-stream', 'cache-control': 'no-store'}},
  );
}
