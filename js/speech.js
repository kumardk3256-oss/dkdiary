// Voice typing through the browser's Web Speech API.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const supported = !!SR;
let rec = null;
export const listening = () => !!rec;
export function stop() { rec?.stop(); }
export function start({ lang, onText, onEnd, onError }) {
  if (!SR) return onError('This browser has no voice typing. Tap the microphone on your keyboard instead.');
  rec = new SR();
  Object.assign(rec, { lang, continuous: true, interimResults: true });
  rec.onresult = e => {
    let fin = '', tmp = '';
    for (const r of e.results) {
      const t = r[0].transcript.trim();
      // Android Chrome repeats everything said so far in each result; keep the longer one.
      if (r.isFinal) fin = t.toLowerCase().startsWith(fin.toLowerCase()) ? t : `${fin} ${t}`.trim();
      else tmp = `${tmp} ${t}`.trim();
    }
    if (tmp.toLowerCase().startsWith(fin.toLowerCase())) tmp = tmp.slice(fin.length).trim();
    onText(`${fin} ${tmp}`.trim());
  };
  rec.onerror = e => {
    const m = { 'not-allowed': 'Microphone access is off. Allow it in the browser’s site settings.', 'service-not-allowed': 'Voice typing is not available here. Use the microphone on your keyboard.',
      network: 'Voice typing needs internet in this browser. Record a voice memo instead, or type.', 'audio-capture': 'No microphone was found.',
      'language-not-supported': 'This language is not available for voice typing here. Change it in Settings.' }[e.error];
    if (m) onError(m);
  };
  rec.onend = () => { rec = null; onEnd(); };
  try { rec.start(); } catch { rec = null; onError('Voice typing could not start. Try again.'); onEnd(); }
}

let mr = null;
export const recording = () => !!mr;
export function stopMemo() { mr?.stop(); }
export async function startMemo(onDone) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const chunks = []; mr = new MediaRecorder(stream);
  mr.ondataavailable = e => chunks.push(e.data);
  mr.onstop = () => {
    stream.getTracks().forEach(t => t.stop());
    const mime = (mr.mimeType || 'audio/webm').split(';')[0]; mr = null;
    onDone(new Blob(chunks, { type: mime }), mime);
  };
  mr.start();
}
