// Invitations stay on this device until the sender chooses a personal channel.
// This feature has no directory, public listing, tracking link or server state.
const plural = (number, one, few, many) => {
  if (number === 1) return one;
  return [2,3,4].includes(number % 10) && ![12,13,14].includes(number % 100) ? few : many;
};

function message(fields, date) {
  const count = fields.songs?.valueAsNumber;
  const size = fields.people?.valueAsNumber;
  const role = fields.role?.value;
  const day = date.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
  const when = day + ', godz. ' + fields.time.value;
  const lines = [];
  if (!role) {
    lines.push('Zapraszam na wspólne kolędowanie!', when);
  } else {
    lines.push(role === 'host' ? 'Czy zechcecie przyjść do nas z kolędą?' :
      'Czy możemy przyjść do Was z kolędą?', when);
    const people = size + ' ' + plural(size, 'osoba', 'osoby', 'osób');
    lines.push(role === 'host' ? 'Miejsca dla gości — ' + people : 'Nasza grupa — ' + people);
    lines.push('Zaśpiewajmy razem ' + count + ' ' + plural(count, 'kolędę', 'kolędy', 'kolęd') + '.');
  }
  if (fields.note.value.trim()) lines.push(fields.note.value.trim());
  lines.push(role ? 'To propozycja. Dajcie znać w odpowiedzi, czy Wam pasuje. Poczekajmy na obustronne potwierdzenie.' :
    'Czy ten termin Ci odpowiada? Daj znać w odpowiedzi.');
  return lines.join('\n');
}

function composer(form, visit) {
  form.innerHTML = `
    ${visit ? `
      <fieldset>
        <legend>Kto kogo odwiedza?</legend>
        <label><input type="radio" name="role" value="host" required> Chcemy przyjąć kolędników</label>
        <label><input type="radio" name="role" value="guest" required> Chcemy pójść z kolędą</label>
      </fieldset>` : ''}
    <div class="visit-pair">
      <label>Dzień<input name="day" type="date" required></label>
      <label>Godzina<input name="time" type="time" required></label>
    </div>
    ${visit ? `
      <div class="visit-pair">
        <label><span class="visit-size">Liczba gości</span><input name="people" type="number" inputmode="numeric" min="1" max="99" required></label>
        <label>Liczba kolęd<input name="songs" type="number" inputmode="numeric" min="1" max="99" required></label>
      </div>` : ''}
    <label>Twoje słowa (opcjonalnie)<textarea name="note" rows="2" maxlength="400" spellcheck="false" placeholder="Adres ustalcie osobno."></textarea></label>
    <p class="visit-check" role="status"></p>
    <div class="visit-result" hidden>
      <label>Treść do przekazania<textarea class="visit-preview" readonly></textarea></label>
      <p>Adeste przekazuje wyłącznie powyższy tekst. Wybierz prywatną rozmowę i sprawdź odbiorców przed wysłaniem. Odpowiedź otrzymasz w wybranej aplikacji.</p>
      <button type="button" class="visit-share primary">Wybierz aplikację</button>
      <a class="visit-sms">Otwórz wiadomość SMS</a>
      <button type="button" class="visit-copy">Skopiuj tekst do schowka</button>
    </div>
    <p role="status"></p>
    <button type="reset">Wyczyść pola</button>`;
  const f = form.elements;
  const box = form.querySelector('.visit-result');
  const preview = form.querySelector('.visit-preview');
  const feedback = form.querySelector('[role=status]');
  const check = form.querySelector('.visit-check');
  const sms = form.querySelector('.visit-sms');
  const share = form.querySelector('.visit-share');
  share.hidden = !navigator.share;
  form.onsubmit = event => event.preventDefault();
  function hint(text) {
    if (check.textContent !== text) check.textContent = text;
  }

  function refresh() {
    feedback.textContent = '';
    preview.value = '';
    sms.removeAttribute('href');
    box.hidden = true;
    if (visit) form.querySelector('.visit-size').textContent =
      f.role.value === 'guest' ? 'Liczba kolędników' : 'Liczba gości';
    if (!form.checkValidity()) {
      hint('Uzupełnij pola, żeby zobaczyć pełną treść wiadomości.' +
        (visit ? ' Podaj liczby od 1 do 99.' : ''));
      return;
    }
    const proposed = new Date(f.day.value + 'T' + f.time.value);
    if (!(proposed > new Date())) {
      hint('Wybierz dzień i godzinę nadchodzącego spotkania.');
      return;
    }
    hint('Sprawdź wiadomość przed wysłaniem.');
    preview.value = message(f, proposed);
    box.hidden = false;
    preview.style.height = 'auto';
    preview.style.height = (preview.scrollHeight + 4) + 'px';
    sms.href = 'sms:?body=' + encodeURIComponent(preview.value);
  }

  form.addEventListener('input', refresh);
  form.addEventListener('reset', () => queueMicrotask(() => {
    refresh();
    form.querySelector('input').focus();
  }));
  share.onclick = async () => {
    try {
      await navigator.share({ text: preview.value });
    } catch (error) {
      if (error.name !== 'AbortError') feedback.textContent = 'Udostępnianie jest niedostępne. Skopiuj tekst do wiadomości.';
    }
  };
  form.querySelector('.visit-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(preview.value);
      feedback.textContent = 'Skopiowano. Wklej tekst w prywatnej wiadomości.';
    } catch {
      preview.focus();
      preview.select();
      feedback.textContent = 'Wybierz „Kopiuj” dla zaznaczonego tekstu.';
    }
  };
  refresh();
}

export function setupVisits(details) {
  details.classList.add('adeste-visits');
  details.innerHTML = `
    <summary>Kolędowanie z bliskimi i sąsiadami</summary>
    <p>Tu przygotujesz osobistą wiadomość do osób, które znasz. Adeste nie zapisuje zaproszeń ani nie dołącza do nich linku.</p>
    <details>
      <summary>Z kolędą po domach</summary>
      <p>Przed wyjściem potwierdźcie wspólnie godzinę, liczbę osób i kolęd. Adres przekażcie sobie prywatnie po uzgodnieniu wizyty.</p>
      <form autocomplete="off"></form>
    </details>
    <details>
      <summary>Umów termin wspólnego śpiewu</summary>
      <form autocomplete="off"></form>
    </details>`;
  const [visit, meeting] = details.querySelectorAll('form');
  composer(visit, true);
  composer(meeting, false);
}
