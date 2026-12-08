// Carmen — Klasyczne polskie kolędy z ekspresją muzyczną, oddechem i podkładem
// Dynamika: 'pp' (szept) | 'p' (cicho) | 'mp' (ciepło) | 'mf' (pełnie) | 'f' (donośnie) | 'ff' (triumfalnie)
// pitch: -2 .. +3 (delikatne unoszenie linii melodycznej)

/**
 * Helper to create a word token cleanly
 * @param {string} text
 * @param {number} start - beat offset inside verse
 * @param {number} dur - duration in beats
 * @param {'pp'|'p'|'mp'|'mf'|'f'|'ff'} dyn
 * @param {number} [pitch=0]
 * @param {boolean} [swell=false]
 */
function w(text, start, dur, dyn = 'mp', pitch = 0, swell = false) {
  return { text, start, dur, dyn, pitch, swell };
}

export const CAROLS = [
  {
    id: 'cicha-noc',
    title: 'Cicha noc',
    subtitle: 'Tradycyjna · F. X. Gruber',
    mood: 'Szeptem, przy świecach',
    key: 'C-dur',
    meter: '3/4',
    beatsPerBar: 3,
    bpm: 112,
    verseLengthBeats: 72,
    startingChord: ['C4', 'E4', 'G4', 'C5'],
    startingNote: 'G4',
    melody: [
      [0, 1.5, 'G4', 0.6], [1.5, 0.5, 'A4', 0.55], [2, 1, 'G4', 0.55], [3, 3, 'E4', 0.5],
      [6, 1.5, 'G4', 0.6], [7.5, 0.5, 'A4', 0.55], [8, 1, 'G4', 0.55], [9, 3, 'E4', 0.5],
      [12, 2, 'D5', 0.72], [14, 1, 'D5', 0.68], [15, 3, 'B4', 0.65],
      [18, 2, 'C5', 0.72], [20, 1, 'C5', 0.65], [21, 3, 'G4', 0.6],
      [24, 2, 'A4', 0.65], [26, 1, 'A4', 0.62], [27, 1.5, 'C5', 0.7], [28.5, 0.5, 'B4', 0.65], [29, 1, 'A4', 0.6],
      [30, 1.5, 'G4', 0.62], [31.5, 0.5, 'A4', 0.6], [32, 1, 'G4', 0.58], [33, 3, 'E4', 0.52],
      [36, 2, 'A4', 0.68], [38, 1, 'A4', 0.65], [39, 1.5, 'C5', 0.72], [40.5, 0.5, 'B4', 0.65], [41, 1, 'A4', 0.62],
      [42, 1.5, 'G4', 0.65], [43.5, 0.5, 'A4', 0.6], [44, 1, 'G4', 0.58], [45, 3, 'E4', 0.52],
      [48, 2, 'D5', 0.8], [50, 1, 'D5', 0.78], [51, 1.5, 'F5', 0.85], [52.5, 0.5, 'D5', 0.75], [53, 1, 'B4', 0.7],
      [54, 3, 'C5', 0.78], [57, 3, 'E5', 0.75],
      [60, 1, 'C5', 0.6], [61, 1, 'G4', 0.52], [62, 1, 'E4', 0.48], [63, 1.5, 'G4', 0.52], [64.5, 0.5, 'F4', 0.48], [65, 1, 'D4', 0.45],
      [66, 6, 'C4', 0.45],
    ],
    chords: [
      [0, 6, ['C3', 'G3', 'C4', 'E4'], 0.35],
      [6, 6, ['C3', 'G3', 'C4', 'E4'], 0.35],
      [12, 6, ['G2', 'D3', 'G3', 'B3'], 0.38],
      [18, 6, ['C3', 'G3', 'C4', 'E4'], 0.38],
      [24, 6, ['F2', 'C3', 'F3', 'A3'], 0.36],
      [30, 6, ['C3', 'G3', 'C4', 'E4'], 0.35],
      [36, 6, ['F2', 'C3', 'F3', 'A3'], 0.36],
      [42, 6, ['C3', 'G3', 'C4', 'E4'], 0.35],
      [48, 6, ['G2', 'D3', 'G3', 'B3'], 0.42],
      [54, 6, ['C3', 'G3', 'C4', 'E4'], 0.4],
      [60, 3, ['C3', 'G3', 'C4'], 0.32],
      [63, 3, ['G2', 'D3', 'G3', 'B3'], 0.3],
      [66, 6, ['C3', 'G3', 'C4', 'E4'], 0.28],
    ],
    verses: [
      {
        number: 1,
        label: 'Zwrotka 1',
        lines: [
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'pp · szeptem',
            words: [
              w('Cicha', 0, 3, 'pp', 0),
              w('noc,', 3, 3, 'pp', -1),
              w('święta', 6, 3, 'p', 0),
              w('noc,', 9, 3, 'p', -1),
            ],
          },
          {
            breathBefore: true,
            chord: 'G · C',
            dynamicLabel: 'mp · ciepło',
            words: [
              w('Pokój', 12, 3, 'mp', 2),
              w('niesie', 15, 3, 'mp', 1),
              w('ludziom', 18, 3, 'mp', 2),
              w('wszem,', 21, 3, 'p', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'F · C',
            dynamicLabel: 'mp · czule',
            words: [
              w('A', 24, 2, 'mp', 0),
              w('u', 26, 1, 'mp', 0),
              w('żłóbka', 27, 2, 'mf', 2),
              w('Matka', 29, 2.5, 'mp', 0),
              w('Święta', 31.5, 4.5, 'p', -1),
            ],
          },
          {
            breathBefore: false,
            chord: 'F · C',
            dynamicLabel: 'mp · kołysząc',
            words: [
              w('Czuwa', 36, 3, 'mp', 1),
              w('sama', 39, 3, 'mf', 2),
              w('uśmiechnięta', 42, 6, 'p', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'G · C',
            dynamicLabel: 'mf · wzniosłość',
            words: [
              w('Nad', 48, 3, 'mf', 2),
              w('Dzieciątka', 51, 3, 'f', 3, true),
              w('snem,', 54, 6, 'mf', 2, true),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G · C',
            dynamicLabel: 'pp · wyciszenie',
            words: [
              w('Nad', 60, 2, 'p', 1),
              w('Dzieciątka', 62, 4, 'pp', 0),
              w('snem.', 66, 6, 'pp', -2),
            ],
          },
        ],
      },
      {
        number: 2,
        label: 'Zwrotka 2',
        lines: [
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · miękko',
            words: [
              w('Cicha', 0, 3, 'p', 0),
              w('noc,', 3, 3, 'p', -1),
              w('święta', 6, 3, 'p', 0),
              w('noc,', 9, 3, 'p', -1),
            ],
          },
          {
            breathBefore: true,
            chord: 'G · C',
            dynamicLabel: 'mp · opowieść',
            words: [
              w('Pastuszkowie', 12, 6, 'mp', 2),
              w('od', 18, 2, 'mp', 2),
              w('swych', 20, 1, 'mp', 2),
              w('trzód', 21, 3, 'mp', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'F · C',
            dynamicLabel: 'mf · żywiej',
            words: [
              w('Biegną', 24, 3, 'mf', 1),
              w('wielce', 27, 3, 'mf', 2),
              w('zadziwieni', 30, 6, 'mp', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'F · C',
            dynamicLabel: 'mf · z blaskiem',
            words: [
              w('Za', 36, 2, 'mp', 1),
              w('anielskim', 38, 4, 'mf', 2),
              w('głosem', 42, 3, 'mp', 0),
              w('pieni', 45, 3, 'p', -1),
            ],
          },
          {
            breathBefore: true,
            chord: 'G · C',
            dynamicLabel: 'f · zachwyt',
            words: [
              w('Gdzie', 48, 3, 'mf', 2),
              w('się', 51, 1.5, 'f', 3),
              w('spełnił', 52.5, 1.5, 'f', 2, true),
              w('cud,', 54, 6, 'f', 2, true),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G · C',
            dynamicLabel: 'pp · wyciszenie',
            words: [
              w('Gdzie', 60, 2, 'p', 1),
              w('się', 62, 1, 'p', 0),
              w('spełnił', 63, 3, 'pp', -1),
              w('cud.', 66, 6, 'pp', -2),
            ],
          },
        ],
      },
      {
        number: 3,
        label: 'Zwrotka 3',
        lines: [
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · dostojnie',
            words: [
              w('Cicha', 0, 3, 'p', 0),
              w('noc,', 3, 3, 'p', -1),
              w('święta', 6, 3, 'mp', 0),
              w('noc,', 9, 3, 'p', -1),
            ],
          },
          {
            breathBefore: true,
            chord: 'G · C',
            dynamicLabel: 'mf · jasno',
            words: [
              w('Narodzony', 12, 6, 'mf', 2),
              w('Boży', 18, 3, 'mf', 2),
              w('Syn,', 21, 3, 'mp', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'F · C',
            dynamicLabel: 'mf · ciepło',
            words: [
              w('Pan', 24, 2, 'mf', 1),
              w('wielkiego', 26, 4, 'mf', 2),
              w('majestatu,', 30, 6, 'mp', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'F · C',
            dynamicLabel: 'mf · szeroko',
            words: [
              w('Niesie', 36, 3, 'mf', 1),
              w('dziś', 39, 3, 'mf', 2),
              w('całemu', 42, 3, 'mp', 0),
              w('światu', 45, 3, 'mp', -1),
            ],
          },
          {
            breathBefore: true,
            chord: 'G · C',
            dynamicLabel: 'f · pełnym głosem',
            words: [
              w('Odkupienie', 48, 6, 'f', 3, true),
              w('win,', 54, 6, 'f', 2, true),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G · C',
            dynamicLabel: 'pp · z pokojem',
            words: [
              w('Odkupienie', 60, 6, 'p', 0),
              w('win.', 66, 6, 'pp', -2),
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'wsrod-nocnej-ciszy',
    title: 'Wśród nocnej ciszy',
    subtitle: 'Tradycyjna polska kolęda',
    mood: 'Od nocnej ciszy do radosnego wołania',
    key: 'C-dur',
    meter: '4/4',
    beatsPerBar: 4,
    bpm: 102,
    verseLengthBeats: 60,
    startingChord: ['C4', 'E4', 'G4', 'C5'],
    startingNote: 'G4',
    melody: [
      // Bars 1-2: Wśród nocnej ciszy
      [0, 2, 'G4', 0.65], [2, 1, 'A4', 0.6], [3, 1, 'F4', 0.6], [4, 2, 'E4', 0.6], [6, 2, 'G4', 0.65],
      // Bars 3-4: głos się rozchodzi
      [8, 2, 'C5', 0.72], [10, 1, 'C5', 0.68], [11, 1, 'D5', 0.7], [12, 2, 'B4', 0.68], [14, 2, 'G4', 0.62],
      // Bars 5-6: Wstańcie, pasterze
      [16, 2, 'G4', 0.78], [18, 1, 'A4', 0.76], [19, 1, 'F4', 0.74], [20, 2, 'E4', 0.74], [22, 2, 'G4', 0.78],
      // Bars 7-8: Bóg się wam rodzi!
      [24, 2, 'C5', 0.85], [26, 1, 'C5', 0.82], [27, 1, 'D5', 0.85], [28, 2, 'B4', 0.8], [30, 2, 'G4', 0.75],
      // Bars 9-10: Czym prędzej się wybierajcie
      [32, 1, 'C5', 0.78], [33, 1, 'C5', 0.78], [34, 1, 'E5', 0.82], [35, 1, 'E5', 0.82],
      [36, 1, 'D5', 0.78], [37, 1, 'D5', 0.76], [38, 2, 'B4', 0.74],
      // Bars 11-12: Do Betlejem pospieszajcie
      [40, 1, 'C5', 0.8], [41, 1, 'C5', 0.8], [42, 1, 'E5', 0.85], [43, 1, 'E5', 0.85],
      [44, 1, 'D5', 0.8], [45, 1, 'D5', 0.78], [46, 2, 'B4', 0.76],
      // Bars 13-15: Przywitać Pana!
      [48, 1, 'C5', 0.85], [49, 1, 'E5', 0.88], [50, 1, 'D5', 0.85], [51, 1, 'B4', 0.82], [52, 4, 'C5', 0.86],
    ],
    chords: [
      [0, 4, ['C3', 'G3', 'C4', 'E4'], 0.36],
      [4, 4, ['C3', 'G3', 'C4', 'E4'], 0.36],
      [8, 4, ['C3', 'G3', 'C4', 'E4'], 0.4],
      [12, 4, ['G2', 'D3', 'G3', 'B3'], 0.38],
      [16, 4, ['C3', 'G3', 'C4', 'E4'], 0.42],
      [20, 4, ['C3', 'G3', 'C4', 'E4'], 0.42],
      [24, 4, ['C3', 'G3', 'C4', 'E4'], 0.45],
      [28, 4, ['G2', 'D3', 'G3', 'B3'], 0.44],
      [32, 4, ['C3', 'G3', 'C4', 'E4'], 0.42],
      [36, 4, ['G2', 'D3', 'G3', 'B3'], 0.42],
      [40, 4, ['C3', 'G3', 'C4', 'E4'], 0.44],
      [44, 4, ['G2', 'D3', 'G3', 'B3'], 0.44],
      [48, 2, ['C3', 'G3', 'C4'], 0.45],
      [50, 2, ['G2', 'D3', 'G3', 'B3'], 0.45],
      [52, 6, ['C3', 'G3', 'C4', 'E4'], 0.45],
    ],
    verses: [
      {
        number: 1,
        label: 'Zwrotka 1',
        lines: [
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · tajemniczo',
            words: [
              w('Wśród', 0, 2, 'p', 0),
              w('nocnej', 2, 2, 'p', 1),
              w('ciszy', 4, 4, 'p', -1),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'mp · narastając',
            words: [
              w('głos', 8, 2, 'mp', 2),
              w('się', 10, 1, 'mp', 2),
              w('rozchodzi:', 11, 5, 'mf', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'f · wezwanie!',
            words: [
              w('Wstańcie,', 16, 4, 'f', 1, true),
              w('pasterze,', 20, 4, 'f', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'ff · radośnie',
            words: [
              w('Bóg', 24, 2, 'ff', 2, true),
              w('się', 26, 1, 'f', 2),
              w('wam', 27, 1, 'f', 3),
              w('rodzi!', 28, 4, 'f', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'mf · żywo',
            words: [
              w('Czym', 32, 1, 'mf', 1),
              w('prędzej', 33, 2, 'mf', 2),
              w('się', 35, 1, 'mf', 2),
              w('wybierajcie,', 36, 4, 'mf', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'f · z zapałem',
            words: [
              w('Do', 40, 1, 'f', 1),
              w('Betlejem', 41, 3, 'f', 2),
              w('pospieszajcie', 44, 4, 'f', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G · C',
            dynamicLabel: 'ff · finał',
            words: [
              w('Przywitać', 48, 3, 'f', 2),
              w('Pana!', 51, 5, 'ff', 2, true),
            ],
          },
        ],
      },
      {
        number: 2,
        label: 'Zwrotka 2',
        lines: [
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'mp · opowieść',
            words: [
              w('Poszli,', 0, 2, 'mp', 0),
              w('znaleźli', 2, 6, 'mp', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'mp · czule',
            words: [
              w('Dzieciątko', 8, 4, 'mf', 2),
              w('w żłobie', 12, 4, 'mp', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'mp · z podziwem',
            words: [
              w('Z wszystkimi', 16, 4, 'mp', 1),
              w('znaki', 20, 4, 'mp', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'mf · pewnie',
            words: [
              w('danymi', 24, 4, 'mf', 2),
              w('sobie.', 28, 4, 'mp', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'mf · z hołdem',
            words: [
              w('Jako', 32, 2, 'mf', 1),
              w('Bogu', 34, 2, 'f', 2),
              w('cześć', 36, 2, 'f', 2),
              w('Mu', 38, 1, 'mf', 1),
              w('dali,', 39, 1, 'mf', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'f · radośnie',
            words: [
              w('A', 40, 1, 'mf', 1),
              w('witając', 41, 3, 'f', 2),
              w('zawołali', 44, 4, 'f', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G · C',
            dynamicLabel: 'ff · z głębi serca',
            words: [
              w('Z wielkiej', 48, 3, 'f', 2),
              w('radości!', 51, 5, 'ff', 2, true),
            ],
          },
        ],
      },
      {
        number: 3,
        label: 'Zwrotka 3',
        lines: [
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · ze wzruszeniem',
            words: [
              w('Ach,', 0, 2, 'p', 0),
              w('witaj,', 2, 2, 'mp', 1),
              w('Zbawco', 4, 4, 'mp', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'mp · tęsknie',
            words: [
              w('z dawna', 8, 4, 'mp', 2),
              w('żądany,', 12, 4, 'mp', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'mf · uroczyście',
            words: [
              w('Cztery', 16, 4, 'mf', 1),
              w('tysiące', 20, 4, 'mf', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'mf · szeroko',
            words: [
              w('lat', 24, 2, 'f', 2),
              w('wyglądany!', 26, 6, 'mf', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'mf · serdecznie',
            words: [
              w('Na', 32, 1, 'mf', 1),
              w('Ciebie', 33, 2, 'mf', 2),
              w('króle,', 35, 2, 'mf', 2),
              w('prorocy', 37, 3, 'mf', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'f · z mocą',
            words: [
              w('Czekali,', 40, 3, 'f', 2),
              w('a', 43, 1, 'f', 2),
              w('Tyś', 44, 1, 'f', 2),
              w('tej', 45, 1, 'f', 1),
              w('nocy', 46, 2, 'f', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G · C',
            dynamicLabel: 'ff · triumfalnie',
            words: [
              w('Nam', 48, 2, 'f', 2),
              w('się', 50, 1, 'f', 2),
              w('objawił!', 51, 5, 'ff', 2, true),
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'bog-sie-rodzi',
    title: 'Bóg się rodzi',
    subtitle: 'Franciszek Karpiński · Polonez',
    mood: 'Majestatycznie, z kontrastem potęgi i pokory',
    key: 'C-dur',
    meter: '3/4',
    beatsPerBar: 3,
    bpm: 94,
    verseLengthBeats: 48,
    startingChord: ['C3', 'G3', 'C4', 'E4', 'C5'],
    startingNote: 'C4',
    melody: [
      // Bars 1-2: Bóg się rodzi, moc truchleje
      [0, 1, 'C4', 0.85], [1, 0.5, 'E4', 0.82], [1.5, 0.5, 'G4', 0.85], [2, 1, 'C5', 0.92],
      [3, 1, 'B4', 0.88], [4, 1, 'A4', 0.85], [5, 1, 'G4', 0.82],
      // Bars 3-4: Pan niebiosów obnażony!
      [6, 1, 'F4', 0.8], [7, 0.5, 'A4', 0.82], [7.5, 0.5, 'G4', 0.8], [8, 1, 'F4', 0.78],
      [9, 2, 'E4', 0.75], [11, 1, 'G4', 0.78],
      // Bars 5-6: Ogień krzepnie, blask ciemnieje
      [12, 1, 'C4', 0.85], [13, 0.5, 'E4', 0.82], [13.5, 0.5, 'G4', 0.85], [14, 1, 'C5', 0.92],
      [15, 1, 'B4', 0.88], [16, 1, 'A4', 0.85], [17, 1, 'G4', 0.82],
      // Bars 7-8: Ma granice Nieskończony
      [18, 1, 'F4', 0.8], [19, 0.5, 'A4', 0.82], [19.5, 0.5, 'G4', 0.8], [20, 1, 'F4', 0.78],
      [21, 3, 'E4', 0.76],
      // Bars 9-10: Wzgardzony, okryty chwałą
      [24, 1, 'G4', 0.65], [25, 1, 'G4', 0.65], [26, 1, 'A4', 0.72],
      [27, 1, 'G4', 0.75], [28, 1, 'F4', 0.72], [29, 1, 'E4', 0.7],
      // Bars 11-12: Śmiertelny Król nad wiekami!
      [30, 1, 'G4', 0.72], [31, 1, 'G4', 0.75], [32, 1, 'A4', 0.82],
      [33, 1, 'G4', 0.85], [34, 1, 'F4', 0.8], [35, 1, 'E4', 0.78],
      // Bars 13-14: A Słowo Ciałem się stało
      [36, 1.5, 'C5', 0.92], [37.5, 0.5, 'B4', 0.88], [38, 1, 'A4', 0.88],
      [39, 1, 'G4', 0.86], [40, 1, 'F4', 0.84], [41, 1, 'E4', 0.82],
      // Bars 15-16: I mieszkało między nami!
      [42, 1, 'D4', 0.82], [43, 1, 'F4', 0.85], [44, 1, 'B4', 0.9], [45, 3, 'C5', 0.95],
    ],
    chords: [
      [0, 3, ['C3', 'G3', 'C4', 'E4'], 0.48],
      [3, 3, ['G2', 'D3', 'G3', 'B3'], 0.45],
      [6, 3, ['F2', 'C3', 'F3', 'A3'], 0.44],
      [9, 3, ['C3', 'G3', 'C4', 'E4'], 0.44],
      [12, 3, ['C3', 'G3', 'C4', 'E4'], 0.48],
      [15, 3, ['G2', 'D3', 'G3', 'B3'], 0.45],
      [18, 3, ['F2', 'C3', 'F3', 'A3'], 0.44],
      [21, 3, ['C3', 'G3', 'C4', 'E4'], 0.42],
      [24, 3, ['G2', 'D3', 'G3', 'B3'], 0.36],
      [27, 3, ['C3', 'G3', 'C4', 'E4'], 0.38],
      [30, 3, ['G2', 'D3', 'G3', 'B3'], 0.42],
      [33, 3, ['C3', 'G3', 'C4', 'E4'], 0.44],
      [36, 3, ['F2', 'C3', 'F3', 'A3'], 0.5],
      [39, 3, ['C3', 'G3', 'C4', 'E4'], 0.48],
      [42, 3, ['G2', 'D3', 'G3', 'B3'], 0.5],
      [45, 3, ['C3', 'G3', 'C4', 'E4'], 0.52],
    ],
    verses: [
      {
        number: 1,
        label: 'Zwrotka 1',
        lines: [
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'ff · majestatycznie',
            words: [
              w('Bóg', 0, 1, 'ff', 0, true),
              w('się', 1, 1, 'f', 1),
              w('rodzi,', 2, 1, 'ff', 3, true),
              w('moc', 3, 1, 'ff', 2, true),
              w('truchleje,', 4, 2, 'f', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'F · C',
            dynamicLabel: 'f · dostojnie',
            words: [
              w('Pan', 6, 1, 'f', 0),
              w('niebiosów', 7, 2, 'f', 1),
              w('obnażony!', 9, 3, 'mf', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'f · z rozmachem',
            words: [
              w('Ogień', 12, 2, 'f', 1),
              w('krzepnie,', 14, 1, 'ff', 3, true),
              w('blask', 15, 1, 'f', 2),
              w('ciemnieje,', 16, 2, 'mf', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'F · C',
            dynamicLabel: 'mf · z podziwem',
            words: [
              w('Ma', 18, 1, 'mf', 0),
              w('granice', 19, 2, 'mf', 1),
              w('Nieskończony.', 21, 3, 'f', 0, true),
            ],
          },
          {
            breathBefore: true,
            chord: 'G · C',
            dynamicLabel: 'p → f · kontrast',
            words: [
              w('Wzgardzony,', 24, 3, 'p', 0),
              w('okryty', 27, 2, 'mf', 1),
              w('chwałą,', 29, 1, 'f', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'f · królewsko',
            words: [
              w('Śmiertelny', 30, 3, 'mp', 1),
              w('Król', 33, 1, 'ff', 2, true),
              w('nad', 34, 1, 'f', 1),
              w('wiekami!', 35, 1, 'f', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'F · C',
            dynamicLabel: 'ff · kulminacja!',
            words: [
              w('A', 36, 1, 'f', 2),
              w('Słowo', 37, 2, 'ff', 3, true),
              w('Ciałem', 39, 1.5, 'ff', 2, true),
              w('się', 40.5, 0.5, 'f', 1),
              w('stało', 41, 1, 'f', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'ff · z mocą',
            words: [
              w('I', 42, 1, 'f', 0),
              w('mieszkało', 43, 2, 'f', 2),
              w('między', 45, 1.5, 'ff', 3, true),
              w('nami!', 46.5, 1.5, 'ff', 3, true),
            ],
          },
        ],
      },
      {
        number: 2,
        label: 'Zwrotka 2',
        lines: [
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'f · pewnie',
            words: [
              w('Cóż', 0, 1, 'f', 0),
              w('masz,', 1, 1, 'f', 1),
              w('niebo,', 2, 1, 'f', 3),
              w('nad', 3, 1, 'mf', 2),
              w('ziemiany?', 4, 2, 'mf', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'F · C',
            dynamicLabel: 'mf · ciepło',
            words: [
              w('Bóg', 6, 1, 'f', 1),
              w('porzucił', 7, 2, 'mf', 1),
              w('szczęście', 9, 1.5, 'mf', 0),
              w('swoje,', 10.5, 1.5, 'mp', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'f · otwarcie',
            words: [
              w('Wszedł', 12, 1, 'f', 0),
              w('między', 13, 1, 'f', 1),
              w('lud', 14, 1, 'ff', 3, true),
              w('ukochany,', 15, 3, 'f', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'F · C',
            dynamicLabel: 'mf · z serdecznością',
            words: [
              w('Dzieląc', 18, 2, 'mf', 1),
              w('z nim', 20, 1, 'mf', 0),
              w('trudy', 21, 1.5, 'mf', 0),
              w('i znoje.', 22.5, 1.5, 'mp', -1),
            ],
          },
          {
            breathBefore: true,
            chord: 'G · C',
            dynamicLabel: 'mp · cicho',
            words: [
              w('Niemało', 24, 3, 'mp', 1),
              w('cierpiał,', 27, 1.5, 'p', 1),
              w('niemało,', 28.5, 1.5, 'p', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'mf · szczerze',
            words: [
              w('Żeśmy', 30, 2, 'mp', 1),
              w('byli', 32, 1, 'mf', 2),
              w('winni', 33, 1.5, 'mf', 1),
              w('sami,', 34.5, 1.5, 'mf', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'F · C',
            dynamicLabel: 'ff · refren',
            words: [
              w('A', 36, 1, 'f', 2),
              w('Słowo', 37, 2, 'ff', 3, true),
              w('Ciałem', 39, 1.5, 'ff', 2, true),
              w('się', 40.5, 0.5, 'f', 1),
              w('stało', 41, 1, 'f', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'ff · z mocą',
            words: [
              w('I', 42, 1, 'f', 0),
              w('mieszkało', 43, 2, 'f', 2),
              w('między', 45, 1.5, 'ff', 3, true),
              w('nami!', 46.5, 1.5, 'ff', 3, true),
            ],
          },
        ],
      },
      {
        number: 3,
        label: 'Zwrotka 3',
        lines: [
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'ff · błogosławieństwo',
            words: [
              w('Podnieś', 0, 1.5, 'ff', 1, true),
              w('rękę,', 1.5, 1.5, 'ff', 3, true),
              w('Boże', 3, 1.5, 'f', 2),
              w('Dziecię,', 4.5, 1.5, 'f', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'F · C',
            dynamicLabel: 'f · uroczyście',
            words: [
              w('Błogosław', 6, 3, 'ff', 2, true),
              w('ojczyznę', 9, 2, 'f', 1),
              w('miłą!', 11, 1, 'f', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'mf · ciepło',
            words: [
              w('W dobrych', 12, 2, 'mf', 1),
              w('radach,', 14, 1, 'f', 3),
              w('w dobrym', 15, 1.5, 'mf', 2),
              w('bycie', 16.5, 1.5, 'mf', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'F · C',
            dynamicLabel: 'f · pewnie',
            words: [
              w('Wspieraj', 18, 2, 'f', 1),
              w('jej', 20, 1, 'f', 1),
              w('siłę', 21, 1.5, 'f', 0),
              w('swą', 22.5, 0.5, 'f', 0),
              w('siłą.', 23, 1, 'f', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'G · C',
            dynamicLabel: 'mp · rodzinnie',
            words: [
              w('Dom', 24, 1, 'mp', 1),
              w('nasz', 25, 1, 'mp', 1),
              w('i', 26, 1, 'mp', 2),
              w('majętność', 27, 2, 'mf', 1),
              w('całą,', 29, 1, 'mf', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'mf · szeroko',
            words: [
              w('I', 30, 1, 'mf', 1),
              w('wszystkie', 31, 2, 'mf', 2),
              w('wioski', 33, 1.5, 'mf', 1),
              w('z miastami!', 34.5, 1.5, 'f', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'F · C',
            dynamicLabel: 'ff · finał',
            words: [
              w('A', 36, 1, 'f', 2),
              w('Słowo', 37, 2, 'ff', 3, true),
              w('Ciałem', 39, 1.5, 'ff', 2, true),
              w('się', 40.5, 0.5, 'f', 1),
              w('stało', 41, 1, 'f', 0),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'ff · z całego serca',
            words: [
              w('I', 42, 1, 'f', 0),
              w('mieszkało', 43, 2, 'f', 2),
              w('między', 45, 1.5, 'ff', 3, true),
              w('nami!', 46.5, 1.5, 'ff', 3, true),
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'przybiezeli-do-betlejem',
    title: 'Przybieżeli do Betlejem',
    subtitle: 'Tradycyjna pastorałka',
    mood: 'Skocznie, radośnie, z uśmiechem',
    key: 'C-dur',
    meter: '4/4',
    beatsPerBar: 4,
    bpm: 118,
    verseLengthBeats: 64,
    startingChord: ['C4', 'E4', 'G4', 'C5'],
    startingNote: 'C5',
    melody: [
      // Bars 1-2: Przybieżeli do Betlejem
      [0, 1, 'C5', 0.78], [1, 1, 'B4', 0.74], [2, 1, 'C5', 0.78], [3, 1, 'D5', 0.8],
      [4, 2, 'E5', 0.84], [6, 2, 'D5', 0.78],
      // Bars 3-4: pasterze
      [8, 1, 'C5', 0.76], [9, 1, 'B4', 0.72], [10, 1, 'A4', 0.7], [11, 1, 'G4', 0.68], [12, 4, 'G4', 0.66],
      // Bars 5-6: Grając skocznie Dzieciąteczku
      [16, 1, 'C5', 0.8], [17, 1, 'B4', 0.76], [18, 1, 'C5', 0.8], [19, 1, 'D5', 0.82],
      [20, 2, 'E5', 0.86], [22, 2, 'D5', 0.8],
      // Bars 7-8: na lirze
      [24, 1, 'C5', 0.78], [25, 1, 'B4', 0.74], [26, 1, 'A4', 0.72], [27, 1, 'G4', 0.7], [28, 4, 'G4', 0.68],
      // Bars 9-10: Chwała na wysokości
      [32, 2, 'G5', 0.92], [34, 1, 'E5', 0.86], [35, 1, 'E5', 0.86],
      [36, 1, 'F5', 0.88], [37, 1, 'D5', 0.84], [38, 2, 'D5', 0.82],
      // Bars 11-12: chwała na wysokości
      [40, 1, 'E5', 0.88], [41, 1, 'C5', 0.84], [42, 1, 'C5', 0.84], [43, 1, 'E5', 0.86],
      [44, 2, 'D5', 0.82], [46, 2, 'G4', 0.78],
      // Bars 13-16: A pokój na ziemi!
      [48, 1, 'C5', 0.82], [49, 1, 'D5', 0.84], [50, 1, 'E5', 0.88], [51, 1, 'F5', 0.9],
      [52, 2, 'E5', 0.88], [54, 2, 'D5', 0.86], [56, 6, 'C5', 0.9],
    ],
    chords: [
      [0, 4, ['C3', 'G3', 'C4', 'E4'], 0.42],
      [4, 4, ['C3', 'G3', 'C4', 'E4'], 0.42],
      [8, 4, ['F2', 'C3', 'F3', 'A3'], 0.4],
      [12, 4, ['G2', 'D3', 'G3', 'B3'], 0.4],
      [16, 4, ['C3', 'G3', 'C4', 'E4'], 0.42],
      [20, 4, ['C3', 'G3', 'C4', 'E4'], 0.42],
      [24, 4, ['F2', 'C3', 'F3', 'A3'], 0.4],
      [28, 4, ['G2', 'D3', 'G3', 'B3'], 0.4],
      [32, 4, ['C3', 'G3', 'C4', 'E4'], 0.48],
      [36, 4, ['G2', 'D3', 'G3', 'B3'], 0.46],
      [40, 4, ['C3', 'G3', 'C4', 'E4'], 0.46],
      [44, 4, ['G2', 'D3', 'G3', 'B3'], 0.44],
      [48, 4, ['C3', 'G3', 'C4', 'E4'], 0.46],
      [52, 4, ['G2', 'D3', 'G3', 'B3'], 0.46],
      [56, 8, ['C3', 'G3', 'C4', 'E4'], 0.48],
    ],
    verses: [
      {
        number: 1,
        label: 'Zwrotka 1',
        lines: [
          {
            breathBefore: true,
            chord: 'C · F · G',
            dynamicLabel: 'mf · skocznie',
            words: [
              w('Przybieżeli', 0, 4, 'mf', 1),
              w('do', 4, 2, 'mf', 2),
              w('Betlejem', 6, 4, 'mf', 1),
              w('pasterze,', 10, 6, 'mp', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · F · G',
            dynamicLabel: 'mf · lekko',
            words: [
              w('Grając', 16, 2, 'mf', 1),
              w('skocznie', 18, 2, 'mf', 2),
              w('Dzieciąteczku', 20, 6, 'mf', 2),
              w('na lirze.', 26, 6, 'mp', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'ff · refren!',
            words: [
              w('Chwała', 32, 2, 'ff', 3, true),
              w('na', 34, 1, 'f', 2),
              w('wysokości,', 35, 5, 'f', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'f · radośnie',
            words: [
              w('chwała', 40, 2, 'f', 2),
              w('na', 42, 1, 'f', 1),
              w('wysokości,', 43, 5, 'f', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G · C',
            dynamicLabel: 'ff · z uśmiechem',
            words: [
              w('A', 48, 1, 'f', 1),
              w('pokój', 49, 3, 'f', 2),
              w('na', 52, 2, 'f', 2),
              w('ziemi!', 54, 8, 'ff', 1, true),
            ],
          },
        ],
      },
      {
        number: 2,
        label: 'Zwrotka 2',
        lines: [
          {
            breathBefore: true,
            chord: 'C · F · G',
            dynamicLabel: 'mf · żywo',
            words: [
              w('Oddawali', 0, 4, 'mf', 1),
              w('swe', 4, 2, 'mf', 2),
              w('ukłony', 6, 4, 'mf', 1),
              w('w pokorze', 10, 6, 'mp', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · F · G',
            dynamicLabel: 'mf · ciepło',
            words: [
              w('Tobie', 16, 2, 'mf', 1),
              w('z serca', 18, 2, 'mf', 2),
              w('ochotnego,', 20, 6, 'mf', 2),
              w('o Boże!', 26, 6, 'f', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'ff · refren!',
            words: [
              w('Chwała', 32, 2, 'ff', 3, true),
              w('na', 34, 1, 'f', 2),
              w('wysokości,', 35, 5, 'f', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'f · radośnie',
            words: [
              w('chwała', 40, 2, 'f', 2),
              w('na', 42, 1, 'f', 1),
              w('wysokości,', 43, 5, 'f', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G · C',
            dynamicLabel: 'ff · pełnym głosem',
            words: [
              w('A', 48, 1, 'f', 1),
              w('pokój', 49, 3, 'f', 2),
              w('na', 52, 2, 'f', 2),
              w('ziemi!', 54, 8, 'ff', 1, true),
            ],
          },
        ],
      },
      {
        number: 3,
        label: 'Zwrotka 3',
        lines: [
          {
            breathBefore: true,
            chord: 'C · F · G',
            dynamicLabel: 'mf · jasno',
            words: [
              w('Anioł', 0, 2, 'mf', 1),
              w('Pański', 2, 2, 'mf', 2),
              w('sam', 4, 2, 'mf', 2),
              w('ogłosił', 6, 4, 'mf', 1),
              w('te dziwy,', 10, 6, 'mp', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · F · G',
            dynamicLabel: 'mf · z zachwytem',
            words: [
              w('Których', 16, 2, 'mf', 1),
              w('oni', 18, 2, 'mf', 2),
              w('nie słyszeli,', 20, 6, 'mf', 2),
              w('jak żywi.', 26, 6, 'mp', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · G',
            dynamicLabel: 'ff · refren!',
            words: [
              w('Chwała', 32, 2, 'ff', 3, true),
              w('na', 34, 1, 'f', 2),
              w('wysokości,', 35, 5, 'f', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G',
            dynamicLabel: 'f · radośnie',
            words: [
              w('chwała', 40, 2, 'f', 2),
              w('na', 42, 1, 'f', 1),
              w('wysokości,', 43, 5, 'f', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'C · G · C',
            dynamicLabel: 'ff · finał',
            words: [
              w('A', 48, 1, 'f', 1),
              w('pokój', 49, 3, 'f', 2),
              w('na', 52, 2, 'f', 2),
              w('ziemi!', 54, 8, 'ff', 1, true),
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'lulajze-jezuniu',
    title: 'Lulajże, Jezuniu',
    subtitle: 'Tradycyjna kołysanka wigilijna',
    mood: 'Czule, kołysząco, miękkim głosem',
    key: 'C-dur',
    meter: '3/4',
    beatsPerBar: 3,
    bpm: 84,
    verseLengthBeats: 48,
    startingChord: ['C4', 'E4', 'G4', 'C5'],
    startingNote: 'E4',
    melody: [
      // Bars 1-2: Lulajże, Jezuniu
      [0, 1, 'E4', 0.58], [1, 1, 'E4', 0.58], [2, 1, 'E4', 0.6],
      [3, 1, 'G4', 0.65], [4, 1, 'F4', 0.6], [5, 1, 'E4', 0.56],
      // Bars 3-4: moja perełko
      [6, 1, 'F4', 0.6], [7, 1, 'D4', 0.55], [8, 1, 'D4', 0.55],
      [9, 1, 'F4', 0.62], [10, 1, 'A4', 0.68], [11, 1, 'G4', 0.62],
      // Bars 5-6: Lulaj, ulubione
      [12, 1, 'E4', 0.58], [13, 1, 'E4', 0.58], [14, 1, 'E4', 0.6],
      [15, 1, 'G4', 0.66], [16, 1, 'F4', 0.6], [17, 1, 'E4', 0.56],
      // Bars 7-8: me pieścidełko
      [18, 1, 'F4', 0.6], [19, 1, 'D4', 0.54], [20, 1, 'D4', 0.52], [21, 3, 'D4', 0.5],
      // Bars 9-10: Lulajże, Jezuniu
      [24, 1, 'G4', 0.66], [25, 1, 'G4', 0.68], [26, 1, 'C5', 0.74],
      [27, 1, 'B4', 0.7], [28, 1, 'A4', 0.66], [29, 1, 'A4', 0.64],
      // Bars 11-12: lulajże, lulaj
      [30, 1, 'A4', 0.65], [31, 1, 'G4', 0.62], [32, 1, 'F4', 0.6],
      [33, 1, 'G4', 0.62], [34, 1, 'E4', 0.58], [35, 1, 'E4', 0.55],
      // Bars 13-14: A Ty Go, Matulu
      [36, 1, 'G4', 0.66], [37, 1, 'G4', 0.68], [38, 1, 'C5', 0.74],
      [39, 1, 'B4', 0.7], [40, 1, 'A4', 0.66], [41, 1, 'A4', 0.62],
      // Bars 15-16: w płaczu utulaj
      [42, 1, 'A4', 0.62], [43, 1, 'G4', 0.58], [44, 1, 'F4', 0.54], [45, 3, 'E4', 0.5],
    ],
    chords: [
      [0, 6, ['C3', 'G3', 'C4', 'E4'], 0.34],
      [6, 6, ['G2', 'D3', 'G3', 'B3'], 0.34],
      [12, 6, ['C3', 'G3', 'C4', 'E4'], 0.34],
      [18, 6, ['G2', 'D3', 'G3', 'B3'], 0.32],
      [24, 3, ['C3', 'G3', 'C4', 'E4'], 0.38],
      [27, 3, ['F2', 'C3', 'F3', 'A3'], 0.38],
      [30, 3, ['G2', 'D3', 'G3', 'B3'], 0.36],
      [33, 3, ['C3', 'G3', 'C4', 'E4'], 0.34],
      [36, 3, ['C3', 'G3', 'C4', 'E4'], 0.38],
      [39, 3, ['F2', 'C3', 'F3', 'A3'], 0.38],
      [42, 3, ['G2', 'D3', 'G3', 'B3'], 0.35],
      [45, 3, ['C3', 'G3', 'C4', 'E4'], 0.3],
    ],
    verses: [
      {
        number: 1,
        label: 'Zwrotka 1',
        lines: [
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · kołysząco',
            words: [
              w('Lulajże,', 0, 3, 'p', 0),
              w('Jezuniu,', 3, 3, 'mp', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'G',
            dynamicLabel: 'p · czule',
            words: [
              w('moja', 6, 3, 'p', -1),
              w('perełko,', 9, 3, 'mp', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · miękko',
            words: [
              w('Lulaj,', 12, 3, 'p', 0),
              w('ulubione', 15, 3, 'mp', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'G',
            dynamicLabel: 'pp · szeptem',
            words: [
              w('me', 18, 1, 'p', 0),
              w('pieścidełko.', 19, 5, 'pp', -1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · F',
            dynamicLabel: 'mf · ciepły refren',
            words: [
              w('Lulajże,', 24, 3, 'mf', 2, true),
              w('Jezuniu,', 27, 3, 'mf', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'mp · kojąco',
            words: [
              w('lulajże,', 30, 3, 'mp', 1),
              w('lulaj,', 33, 3, 'p', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · F',
            dynamicLabel: 'mf · z troską',
            words: [
              w('A Ty Go,', 36, 3, 'mf', 2),
              w('Matulu,', 39, 3, 'mf', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'pp · utulenie',
            words: [
              w('w płaczu', 42, 3, 'p', 1),
              w('utulaj.', 45, 3, 'pp', -1),
            ],
          },
        ],
      },
      {
        number: 2,
        label: 'Zwrotka 2',
        lines: [
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · delikatnie',
            words: [
              w('Zamknijże', 0, 3, 'p', 0),
              w('znużone', 3, 3, 'mp', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'G',
            dynamicLabel: 'p · miękko',
            words: [
              w('płaczem', 6, 3, 'p', -1),
              w('powieczki,', 9, 3, 'mp', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · czule',
            words: [
              w('Utulże', 12, 3, 'p', 0),
              w('zemdlone', 15, 3, 'mp', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'G',
            dynamicLabel: 'pp · szeptem',
            words: [
              w('łkaniem', 18, 2, 'p', 0),
              w('usteczki.', 20, 4, 'pp', -1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · F',
            dynamicLabel: 'mf · ciepły refren',
            words: [
              w('Lulajże,', 24, 3, 'mf', 2, true),
              w('Jezuniu,', 27, 3, 'mf', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'mp · kojąco',
            words: [
              w('lulajże,', 30, 3, 'mp', 1),
              w('lulaj,', 33, 3, 'p', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · F',
            dynamicLabel: 'mf · z troską',
            words: [
              w('A Ty Go,', 36, 3, 'mf', 2),
              w('Matulu,', 39, 3, 'mf', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'pp · utulenie',
            words: [
              w('w płaczu', 42, 3, 'p', 1),
              w('utulaj.', 45, 3, 'pp', -1),
            ],
          },
        ],
      },
      {
        number: 3,
        label: 'Zwrotka 3',
        lines: [
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · pogodnie',
            words: [
              w('Lulajże,', 0, 3, 'p', 0),
              w('piękniuchny', 3, 3, 'mp', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'G',
            dynamicLabel: 'p · ciepło',
            words: [
              w('nasz', 6, 2, 'p', -1),
              w('Aniołeczku,', 8, 4, 'mp', 1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C',
            dynamicLabel: 'p · miękko',
            words: [
              w('Lulajże,', 12, 3, 'p', 0),
              w('wdzięczniuchny', 15, 3, 'mp', 1),
            ],
          },
          {
            breathBefore: false,
            chord: 'G',
            dynamicLabel: 'pp · szeptem',
            words: [
              w('świata', 18, 2, 'p', 0),
              w('Kwiateczku.', 20, 4, 'pp', -1),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · F',
            dynamicLabel: 'mf · ciepły refren',
            words: [
              w('Lulajże,', 24, 3, 'mf', 2, true),
              w('Jezuniu,', 27, 3, 'mf', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'mp · kojąco',
            words: [
              w('lulajże,', 30, 3, 'mp', 1),
              w('lulaj,', 33, 3, 'p', 0),
            ],
          },
          {
            breathBefore: true,
            chord: 'C · F',
            dynamicLabel: 'mf · z troską',
            words: [
              w('A Ty Go,', 36, 3, 'mf', 2),
              w('Matulu,', 39, 3, 'mf', 2),
            ],
          },
          {
            breathBefore: false,
            chord: 'G · C',
            dynamicLabel: 'pp · wyciszenie',
            words: [
              w('w płaczu', 42, 3, 'p', 1),
              w('utulaj.', 45, 3, 'pp', -1),
            ],
          },
        ],
      },
    ],
  },
];

export function getCarolById(id) {
  return CAROLS.find((c) => c.id === id) || CAROLS[0];
}

/**
 * Flatten all lines of a carol with absolute beat ranges for fast rendering & seeking.
 */
export function buildSongTimeline(carol) {
  const flatLines = [];
  const verseOffsets = [];

  carol.verses.forEach((verse, vIdx) => {
    const verseStartBeat = vIdx * carol.verseLengthBeats;
    verseOffsets.push({
      verseIndex: vIdx,
      label: verse.label,
      startBeat: verseStartBeat,
      firstLineIndex: flatLines.length,
    });

    verse.lines.forEach((line, lIdx) => {
      const words = line.words.map((word) => ({
        ...word,
        absStart: verseStartBeat + word.start,
        absEnd: verseStartBeat + word.start + word.dur,
      }));
      const lineStart = words.length ? words[0].absStart : verseStartBeat;
      const lineEnd = words.length ? words[words.length - 1].absEnd : verseStartBeat + 4;
      flatLines.push({
        lineIndex: flatLines.length,
        verseIndex: vIdx,
        verseLabel: verse.label,
        isVerseStart: lIdx === 0,
        breathBefore: Boolean(line.breathBefore),
        chord: line.chord || '',
        dynamicLabel: line.dynamicLabel || '',
        startBeat: lineStart,
        endBeat: lineEnd,
        words,
      });
    });
  });

  return {
    flatLines,
    verseOffsets,
    totalBeats: carol.verses.length * carol.verseLengthBeats,
  };
}
