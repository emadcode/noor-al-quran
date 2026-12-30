# نور القرآن | Noor Al-Quran

A lightweight Arabic RTL Quran reader. This redesign preserves the original 114-surah index, 12 reciters and existing `noor_bookmarks` on-device records.

## Run

This is a static site; no framework, backend or build step is required.

```sh
python -m http.server 8080
```

Open http://localhost:8080. For regression tests:

```sh
npm ci
npm test
```

Tests use jsdom and explicitly labeled test fixtures, **not** a real audio browser. The optional `NOOR_REAL_FIXTURES` environment variable points at local JSON files `noor-real-1.json`, `noor-real-2.json` and `noor-real-tafsir.json` downloaded from the documented Quran API endpoints. Production never uses the fixtures.

## Experience

- Reading-first layout, Arabic RTL navigation and dedicated mobile index drawer.
- Day/night themes; local Quranic and Arabic UI fonts; adjustable type and continuous or verse-by-verse reading.
- 114 chapters; index filtering by title/number and Meccan/Medinan classification; deep links to chapter/verse.
- Local bookmarks, last selected verse, reciter/reading preferences, copy verse, Tafsir al-Muyassar and non-intrusive remembrances.
- Persistent audio player with seek, volume, previous/next, repeat, follow and reciter selection. Audio errors do not skip verses.
- Loading, retry and empty states; safe text rendering, source edition and verse-count validation, and stale request cancellation.
- Reduced motion, labeled controls, keyboard focus and local file assets.

## Data sources

- Original metadata and reciters are preserved from the previous repository.
- Quran text: [Al Quran Cloud – quran-uthmani](https://alquran.cloud/api), verified edition and expected verse counts. API text is displayed without modification.
- Tafsir: [Al Quran Cloud – ar.muyassar](https://alquran.cloud/api), validated chapter/verse and edition. The project does not generate Quran text or interpretations.
- Recitation: existing [EveryAyah](https://everyayah.com/) URLs. Audio and Quran/Tafsir loading require internet; no offline Quran/audio claim is made.

## Design and dependencies

Design research: UI/UX Pro Max (reading/library product, RTL minimalism, keyboard and touch interaction), website-design (content-first hierarchy), and [Quran.com study experience](https://quran.com/about-us) as a functional reference, not a copied layout. A quiet ink-green / paper-white and night palette, locally hosted typography and restrained motion were selected for long reading.

- [Lucide Static](https://lucide.dev/guide/static) **1.97.0**: only selected SVG icons, in `assets/icons/lucide.svg`; license included.
- [Fontsource Amiri Quran](https://fontsource.org/fonts/amiri-quran) **6.0.0**, and [Noto Sans Arabic](https://fontsource.org/fonts/noto-sans-arabic) **6.0.0**: selected WOFF2 subsets locally served, OFL licenses included.
- jsdom 26.1.0: development-only DOM regression tests.
- No new runtime JavaScript framework, tracking, paid service, or scheduled GitHub Action.

`index_1.html` is a compatibility redirect for the duplicate legacy entry point. Review and deploy the new branch separately before replacing main.
