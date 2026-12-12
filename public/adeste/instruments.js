import { CAROLS } from '../js/carols.js';

// Each strike is initiated by a local gesture. The clock moves only the visual cue.
function sound(ctx, bell, at, active) {
  function partial(hz, endHz, gain, seconds) {
    const source = ctx.createOscillator(), envelope = ctx.createGain();
    source.frequency.setValueAtTime(hz, at);
    source.frequency.exponentialRampToValueAtTime(endHz, at + Math.min(.09, seconds));
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(gain, at + .005);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + seconds);
    source.connect(envelope);
    envelope.connect(ctx.destination);
    source.onended = () => {
      active.delete(source);
      source.disconnect();
      envelope.disconnect();
    };
    active.add(source);
    source.start(at);
    source.stop(at + seconds + .01);
  }
  if (bell) {
    // All five timed arrangements are in C.
    partial(1046.5, 1046.5, .075, 1.15);
    partial(2093, 2093, .025, .6);
    partial(2825, 2825, .008, .22);
  } else {
    partial(196, 99, .27, .33);
    partial(376, 220, .09, .12);
    partial(845, 445, .024, .044);
  }
}

export function setupInstruments(details) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const empty = {sync(){}, stop(){}};
  if (!details) return empty;
  details.innerHTML = '<summary>Domowa kapela</summary>';
  if (!Audio) {
    details.insertAdjacentHTML('beforeend', '<p>Ta przeglądarka nie obsługuje instrumentów.</p>');
    return empty;
  }

  details.insertAdjacentHTML('beforeend', `
    <p>W pieśniach z rytmem dotknij instrumentu, żeby zagrać. Dźwięk powstaje tylko na tym urządzeniu.</p>
    <fieldset class="instrument-choice">
      <legend>Twój instrument</legend>
      <label><input type="radio" name="instrument" value="off" checked> Bez instrumentu</label>
      <label><input type="radio" name="instrument" value="drum"> Bębenek</label>
      <label><input type="radio" name="instrument" value="bell"> Dzwonek</label>
    </fieldset>
    <label class="instrument-assist" hidden>
      <input type="checkbox">
      Zagraj w rytmie
      <small>Złota obwódka zapowiada uderzenie. Dotknij chwilę wcześniej. Bębenek poczeka na miarę, a spóźnione uderzenie pominie.</small>
    </label>
    <button type="button" class="instrument-try" hidden>Wypróbuj dźwięk</button>
    <p role="status" class="instrument-error"></p>
  `);
  const assist = details.querySelector('.instrument-assist');
  const aligned = assist.querySelector('input');
  const demo = details.querySelector('.instrument-try');
  const error = details.querySelector('.instrument-error');
  const pad = document.createElement('div');
  pad.className = 'instrument-pad';
  pad.hidden = true;
  pad.setAttribute('role','group');
  pad.setAttribute('aria-label','Domowa kapela');
  pad.innerHTML = `
    <button type="button" class="instrument-hit"></button>
    <button type="button" class="instrument-exit" aria-label="Odłóż instrument">×</button>
    <span role="status"></span>`;
  document.body.append(pad);
  const hit = pad.querySelector('.instrument-hit');
  const status = pad.querySelector('span');
  const off = details.querySelector('[value="off"]');
  const active = new Set();
  let totalBeats, selected = 'off', ctx, clock, song, beat, start, timer;
  let lastBeat = -1, lastStrike = -Infinity;

  function stop() {
    clearInterval(timer);
    timer = undefined;
    song = null;
    pad.hidden = true;
    document.body.classList.remove('has-instrument');
    status.textContent = '';
    lastBeat = -1;
    lastStrike = -Infinity;
    for (const source of active) source.stop();
    active.clear();
    if (ctx) {
      ctx.close().catch(()=>{});
      ctx = null;
    }
  }

  function tick() {
    const elapsed = clock() - start;
    if (elapsed >= beat * totalBeats) return stop();
    const next = Math.ceil(elapsed / beat);
    hit.classList.toggle('ready', next >= 0 && next < totalBeats && next * beat - elapsed <= beat * .48);
  }

  function sync(state, nowFn = Date.now) {
    const carol = CAROLS[state?.song];
    if (!carol || !Number.isFinite(state.at) || state.at <= 0 ||
        !(state.tempo > 0) || selected === 'off') return stop();
    const duration = 60000 / carol.bpm * 100 / state.tempo;
    clock = nowFn;
    if (song === carol && start === state.at && beat === duration) return;
    stop();
    start = state.at;
    song = carol;
    totalBeats = carol.verseLengthBeats * (carol.verses.length - state.verse);
    beat = duration;
    hit.textContent = selected === 'bell' ? 'Dzwonek' : 'Bębenek';
    pad.hidden = false;
    document.body.classList.add('has-instrument');
    timer = setInterval(tick, 45);
    tick();
  }

  function play(test) {
    if (selected === 'off' || document.hidden || (!test && !song)) return;
    const failure = () => {
      (test ? error : status).textContent = 'Dźwięk niedostępny. Sprawdź ustawienia telefonu.';
    };
    error.textContent = status.textContent = '';
    let delay = 0;
    if (!test && selected === 'drum' && aligned.checked) {
      const elapsed = clock() - start;
      const next = Math.ceil(elapsed / beat);
      delay = next * beat - elapsed;
      if (next < 0 || next >= totalBeats || next === lastBeat || delay > beat * .48) return;
      lastBeat = next;
    }
    const now = performance.now();
    if (now - lastStrike < 65) return;
    lastStrike = now;
    try {
      if (!ctx) ctx = new Audio({latencyHint:'interactive'});
      const current = ctx;
      if (current.state !== 'running') current.resume().catch(() => {
        if (ctx === current) failure();
      });
      const latency = (current.baseLatency || 0) + (current.outputLatency || 0);
      sound(current, selected === 'bell', current.currentTime + Math.max(0, delay / 1000 - latency), active);
    } catch { failure(); }
  }

  function choose() {
    stop();
    selected = details.querySelector('input[name="instrument"]:checked').value;
    assist.hidden = selected !== 'drum';
    demo.hidden = selected === 'off';
    error.textContent = '';
  }
  details.querySelectorAll('input[name="instrument"]').forEach(r => r.onchange = choose);
  demo.onclick = () => play(true);
  pad.querySelector('.instrument-exit').onclick = () => {
    off.checked = true;
    choose();
  };
  // Pointer strikes sound on contact. Native keyboard and AT activation use click.
  hit.onpointerdown = event => {
    if (event.isPrimary && event.button === 0) play(false);
  };
  hit.onclick = event => {
    if (!event.detail || !window.PointerEvent) play(false);
  };
  choose();
  return {sync, stop};
}
