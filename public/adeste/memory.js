// Audio never enters the meeting protocol. Keep each take in memory until the
// family explicitly downloads it or opts into a copy in this browser.
const MAX_SECONDS = 12 * 60;

function archive(operation) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('adeste-memories', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('audio', { autoIncrement: true });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('audio', operation ? 'readwrite' : 'readonly');
        const store = tx.objectStore('audio');
        const items = [];
        tx.oncomplete = () => resolve(items);
        tx.onabort = () => reject(tx.error);
        if (operation) operation(store);
        else {
          const cursor = store.openCursor(null, 'prev');
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (!row) return;
            items.push({ ...row.value, id: row.primaryKey });
            row.continue();
          };
        }
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

function duration(seconds) {
  return Math.floor(seconds / 60) + ' min ' + String(seconds % 60).padStart(2, '0') + ' s';
}

function trackCard(item) {
  const { audio, time, seconds } = item;
  const stamp = new Date(time);
  const title = stamp.toLocaleString('pl-PL', { dateStyle: 'long', timeStyle: 'short' });
  const ext = audio.type.includes('mp4') ? 'm4a' : audio.type.includes('ogg') ? 'ogg' :
    audio.type.includes('wav') ? 'wav' : 'webm';
  const name = 'Adeste-' + stamp.toISOString().slice(0, 19).replaceAll(':', '-') + '.' + ext;
  const card = document.createElement('div');
  card.className = 'memory-track';
  card.innerHTML = `
    <h3></h3>
    <audio controls preload="none" disableremoteplayback controlslist="noremoteplayback"></audio>
    <p class="memory-problem" role="status"></p>
    <a download>Pobierz plik</a>
    <button class="memory-share" hidden>Udostępnij bliskim</button>
    <button class="memory-delete"></button>`;
  card.querySelector('h3').textContent = title + ' · ' + duration(seconds);
  const player = card.querySelector('audio');
  const url = URL.createObjectURL(audio);
  player.src = url;
  player.setAttribute('aria-label', 'Nagranie z dnia ' + title);
  const problem = card.querySelector('.memory-problem');
  player.onerror = () => {
    problem.textContent = 'Nie udało się odtworzyć nagrania. Pobierz plik i sprawdź go w odtwarzaczu.';
  };
  const download = card.querySelector('a');
  download.href = url;
  download.download = name;
  download.textContent += ' (.' + ext + ')';
  const share = card.querySelector('.memory-share');
  if (navigator.share && navigator.canShare) {
    // Keep the timestamp in the family archive and out of shared filenames.
    const file = new File([audio], 'Adeste.' + ext, { type: audio.type.split(';')[0] });
    const data = { files: [file] };
    if (navigator.canShare(data)) {
      share.hidden = false;
      share.onclick = async () => {
        if (!confirm('Czy nagrane osoby zgodziły się na udostępnienie? W kolejnym kroku wybierz zaufanych odbiorców i sprawdź, kto usłyszy nagranie.')) return;
        try {
          await navigator.share(data);
        } catch (error) {
          if (error.name !== 'AbortError') problem.textContent = 'Nie udało się udostępnić. Pobierz plik i prześlij go z telefonu.';
        }
      };
    }
  }
  return card;
}

function clearCards(area) {
  for (const player of area.querySelectorAll('audio')) {
    player.pause();
    URL.revokeObjectURL(player.src);
  }
  area.replaceChildren();
}

export function setupMemory(container) {
  container.innerHTML = `
    <summary>Rodzinne wspomnienia</summary>
    <p>Zachowaj głosy bliskich. Nagranie zostaje u Ciebie. Adeste nie wysyła go na serwer.</p>
    <div class="memory-create">
      <p>Zapowiedz nagranie przed śpiewem. Zatrzymamy je po 12 minutach albo gdy opuścisz tę kartę.</p>
      <label><input type="checkbox" autocomplete="off"> Wszyscy obecni zgadzają się na nagranie, w tym opiekunowie dzieci.</label>
      <button class="primary" disabled>Nagraj nasze głosy</button>
    </div>
    <p class="memory-state" role="status" tabindex="-1"></p>
    <div class="memory-take"></div>
    <h3 tabindex="-1">Na tym urządzeniu</h3>
    <p>Kopie w przeglądarce mogą zniknąć po wyczyszczeniu danych, zamknięciu trybu prywatnego lub przy braku miejsca. Ważne nagrania pobierz do plików.</p>
    <p class="memory-archive-state" role="status"></p>
    <div class="memory-list"></div>`;
  const el = selector => container.querySelector(selector);
  const create = el('.memory-create');
  const consent = create.querySelector('input');
  const start = create.querySelector('button');
  const state = el('.memory-state');
  const take = el('.memory-take');
  const list = el('.memory-list');
  const archiveState = el('.memory-archive-state');
  let loaded = false;

  async function load() {
    try {
      const items = await archive();
      clearCards(list);
      for (const item of items) {
        const card = trackCard(item);
        const remove = card.querySelector('.memory-delete');
        remove.textContent = 'Usuń z przeglądarki';
        remove.onclick = async () => {
          if (!confirm('Usunąć tę kopię z przeglądarki? Pobrane pliki zostaną na urządzeniu.')) return;
          try {
            await archive(store => store.delete(item.id));
            await load();
            container.querySelector('h3[tabindex]').focus();
          } catch {
            archiveState.textContent = 'Nie udało się usunąć kopii. Spróbuj ponownie.';
          }
        };
        list.append(card);
      }
      archiveState.textContent = items.length ? '' : 'Tu pojawią się zapisane kopie.';
      loaded = true;
    } catch {
      archiveState.textContent = 'Przeglądarka nie udostępnia archiwum. Możesz pobrać nowe nagranie bezpośrednio do plików.';
    }
  }
  function pausePlayback() {
    for (const player of container.querySelectorAll('audio')) player.pause();
  }
  container.addEventListener('toggle', () => {
    if (container.open && !loaded) load();
    if (!container.open) pausePlayback();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pausePlayback(); });
  if (container.open) load();

  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    create.textContent = window.isSecureContext ? 'Ta przeglądarka nie obsługuje nagrywania głosu.' :
      'Aby użyć mikrofonu, otwórz Adeste przez HTTPS.';
    return;
  }
  function clearConsent() {
    consent.checked = false;
    start.disabled = true;
  }
  consent.onchange = () => { start.disabled = !consent.checked; };
  container.addEventListener('toggle', () => { if (!container.open) clearConsent(); });

  // Keep the stop control reachable when the song replaces the home screen.
  const bar = document.createElement('div');
  bar.id = 'memory-bar';
  bar.hidden = true;
  bar.innerHTML = '<span role="timer"></span><button>Zatrzymaj nagranie</button>';
  document.body.append(bar);
  const stop = bar.querySelector('button');
  const timer = bar.querySelector('span');

  function beforeLeave(event) {
    event.preventDefault();
    event.returnValue = true;
  }

  function reset(message) {
    window.removeEventListener('beforeunload', beforeLeave);
    bar.hidden = true;
    create.hidden = false;
    state.textContent = message;
    clearCards(take);
    if (container.open && !document.hidden) state.focus();
  }

  function review(item, interrupted) {
    state.textContent = (interrupted ? 'Nagranie przerwane. Sprawdź, co udało się zachować. ' : '') +
      'To nagranie zniknie po zamknięciu strony. Pobierz plik lub zapisz kopię w przeglądarce.';
    const card = trackCard(item);
    const save = document.createElement('button');
    save.className = 'primary';
    save.textContent = 'Zapisz w tej przeglądarce';
    const discard = card.querySelector('.memory-delete');
    discard.textContent = 'Odrzuć nagranie';
    discard.onclick = () => {
      if (confirm('Odrzucić nagranie? Pobrane pliki pozostaną na urządzeniu.')) reset('Odrzucono nagranie.');
    };
    save.onclick = async () => {
      discard.disabled = save.disabled = true;
      try {
        await archive(store => store.add(item));
        reset('Zapisano kopię w tej przeglądarce.');
        await load();
      } catch {
        discard.disabled = save.disabled = false;
        state.textContent = 'Nie udało się zapisać kopii w przeglądarce. Pobierz plik przed zamknięciem strony.';
      }
    };
    discard.before(save);
    take.append(card);
  }

  let pending = null;
  let active;
  function cancelRequest() {
    pending = null;
    reset('Anulowano prośbę o dostęp do mikrofonu.');
  }
  function background() {
    clearConsent();
    if (pending) cancelRequest();
    active?.();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) background(); });
  window.addEventListener('pagehide', background);

  start.onclick = async () => {
    if (!consent.checked || active || pending) return;
    clearConsent();
    pausePlayback();
    create.hidden = true;
    state.textContent = 'Oczekiwanie na zgodę na użycie mikrofonu…';
    bar.hidden = false;
    timer.textContent = 'Mikrofon';
    stop.textContent = 'Anuluj';
    const request = {};
    pending = request;
    stop.onclick = cancelRequest;
    stop.focus({preventScroll: true});
    let stream;
    const release = () => stream?.getTracks().forEach(track => track.stop());
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (pending !== request) return release();
      if (document.hidden) {
        release();
        return cancelRequest();
      }
      const recorder = new MediaRecorder(stream);
      const parts = [];
      let interrupted = false;
      const time = Date.now();
      const began = performance.now();
      const seconds = () => Math.floor((performance.now() - began) / 1000);
      recorder.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
      recorder.onstop = () => {
        release();
        clearInterval(interval);
        active = null;
        bar.hidden = true;
        if (!parts.length) return reset('Brak dźwięku do zapisania. Sprawdź mikrofon i spróbuj ponownie.');
        const audio = new Blob(parts, { type: parts[0].type || recorder.mimeType });
        review({ audio, time, seconds: seconds() }, interrupted);
        container.open = true;
        if (!container.getClientRects().length) {
          bar.hidden = false;
          timer.textContent = 'Nagranie czeka w pamięci. Zapisz je po śpiewie.';
          stop.textContent = 'Rozumiem';
          stop.onclick = () => { bar.hidden = true; };
        } else if (!document.hidden) {
          take.querySelector('audio').focus();
        }
      };
      recorder.start(1000);
      window.addEventListener('beforeunload', beforeLeave);
      pending = null;
      active = () => {
        if (recorder.state !== 'inactive') recorder.stop();
        release();
      };
      recorder.onerror = () => {
        interrupted = true;
        if (recorder.state !== 'inactive') recorder.stop();
        release();
      };
      stream.getAudioTracks()[0].onended = recorder.onerror;
      stop.textContent = 'Zatrzymaj nagranie';
      stop.onclick = active;
      stop.focus({preventScroll: true});
      state.textContent = 'Trwa nagrywanie.';
      timer.textContent = '● 0 min 00 s';
      const interval = setInterval(() => {
        timer.textContent = '● ' + duration(seconds());
        if (seconds() >= MAX_SECONDS) active?.();
      }, 1000);
    } catch {
      release();
      if (pending !== request) return;
      pending = null;
      reset('Nie udało się rozpocząć nagrania. Sprawdź dostęp do mikrofonu w ustawieniach przeglądarki.');
    }
  };
}
