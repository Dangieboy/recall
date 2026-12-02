# Recall

Karteikarten-App ohne Zeitintervalle: Du bewertest dich nach jeder Karte selbst,
die App merkt sich Status und Verlauf. Statische Web-App (Vite + React + TypeScript),
Backend komplett in Supabase.

## Voraussetzungen

- Node.js 20+ (getestet mit 24)
- Ein Supabase-Projekt (Free-Tier reicht)

## Einrichtung

### 1. Abhängigkeiten installieren

```bash
npm install
```

### 2. Umgebungsvariablen

`.env.example` nach `.env` kopieren und ausfüllen:

```
VITE_SUPABASE_URL=https://<projekt-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...
```

Beide Werte findest du im Supabase-Dashboard unter **Settings → API Keys**
(Publishable key) bzw. die URL unter **Settings → Data API**. Verwende **nie**
den Secret- bzw. `service_role`-Key – die App verweigert den Start damit.

### 3. Datenbankschema anlegen

1. Dashboard → **SQL Editor** → **New query**
2. Inhalt von [`supabase/schema.sql`](supabase/schema.sql) komplett einfügen → **Run**
3. Prüfen: Unter **Table Editor** gibt es `decks`, `cards`, `reviews`, `study_sessions`,
   `user_settings` (jeweils mit „RLS enabled“), unter **Storage** den privaten Bucket `media`.

Das Skript ist idempotent – du kannst es nach Änderungen erneut ausführen,
ohne Daten zu verlieren.

> **Update:** Statistik und Deck-Übersicht brauchen die Funktionen
> `card_status_counts`, `review_daily_stats` und `card_tags`. Wenn dein Schema
> älter ist, `schema.sql` einmal erneut ausführen – sonst meldet die App
> „Die Datenbank ist nicht auf dem neuesten Stand“.

### 4. Auth konfigurieren

1. **Registrierung abschalten:** Authentication → **Sign In / Providers** →
   „Allow new users to sign up“ ausschalten. (Die App hat bewusst kein
   Registrierungsformular.)
2. **Konto anlegen:** Authentication → **Users** → **Add user** → **Create new user**,
   E-Mail + Passwort eingeben, „Auto Confirm User“ anhaken.
3. **Redirect-URLs:** Authentication → **URL Configuration**
   - Site URL: `http://localhost:5173`
   - Redirect URLs: `http://localhost:5173/**` hinzufügen
   - Später zusätzlich die URL deines Hostings (z. B. `https://<name>.netlify.app/**`).

> **Magic Links:** Der eingebaute E-Mail-Versand von Supabase ist stark limitiert
> (wenige Mails pro Stunde) und schickt nur an E-Mail-Adressen von Mitgliedern
> deines Supabase-Teams. Für dich selbst reicht das. Den Link im **selben Browser**
> öffnen, in dem du ihn angefordert hast (PKCE) – sonst mit Passwort anmelden.

### 5. Starten

```bash
npm run dev      # Entwicklungsserver auf http://localhost:5173
npm test         # Unit-Tests (Vitest)
npm run build    # Produktions-Build nach dist/
```

> **Windows:** Vitest unter Windows aus `C:\…` (großer Laufwerksbuchstabe)
> starten. Bei einem Arbeitsverzeichnis `c:\…` bricht es mit
> „failed to find the current suite“ ab.

## Auf dem Handy nutzen

Die App ist eine Web-App mit App-Manifest: Einmal online gestellt, lässt sie sich
auf dem Handy wie eine App auf den Startbildschirm legen (eigenes Icon, Vollbild).

1. **Online stellen** (HTTPS ist Pflicht) – über GitHub Pages, automatisch bei jedem
   Push auf `main` ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)):
   - Repository → **Settings → Secrets and variables → Actions → New repository secret**:
     `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` (Werte wie in `.env`; nur der
     Publishable Key – er steht nach dem Build ohnehin im ausgelieferten JavaScript).
   - **Settings → Pages → Build and deployment → Source: „GitHub Actions“**.
   - Unter **Actions** den Workflow „Deploy to GitHub Pages“ starten (oder pushen).
     Die App liegt dann unter `https://<github-name>.github.io/<repo>/`.
   - GitHub Pages ist im kostenlosen Plan nur für **öffentliche** Repositories verfügbar.
     Alternative ohne Veröffentlichung des Codes: `npm run build` und den Ordner
     `dist/` auf <https://app.netlify.com/drop> ziehen.
2. **Supabase:** Authentication → URL Configuration → die neue Adresse
   (z. B. `https://<github-name>.github.io/<repo>/**`) bei den Redirect URLs ergänzen
   (nur für Magic Links nötig).
3. **Auf dem Handy** die Adresse öffnen und anmelden, dann
   - **Android (Chrome):** Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“
   - **iPhone (Safari):** Teilen-Symbol → „Zum Home-Bildschirm“

**Synchronisation:** Alle Daten liegen in Supabase. Kommt die App in den Vordergrund
(App-Wechsel am Handy, Fenster wieder aktiv) oder ist wieder online, lädt sie Decks,
Statistik und Einstellungen neu und sendet offline gespeicherte Bewertungen. Gerätebezogen
bleiben nur Ansicht-Einstellungen (Hell/Dunkel, Lern-Filter) und eine angefangene Session.

**Updates:** Jeder Build schreibt `version.json`. Die laufende App prüft beim Start, alle
30 Minuten und beim Zurückkehren, ob eine neue Version veröffentlicht wurde, und lädt sie
beim nächsten Zurückkehren in die App automatisch (im Karteneditor erst nach Rückfrage).

> Über `npm run dev -- --host` und `http://<PC-IP>:5173` im WLAN lässt sich die App
> zwar öffnen, aber ohne HTTPS sperrt der Browser Funktionen, die Lernen und Export
> brauchen. Zum Nutzen daher immer die HTTPS-Adresse verwenden.

## Funktionen

- **Decks:** beliebig verschachtelt, umbenennen/verschieben/löschen, Statusbalken je Deck
  (Unterdecks werden mitgezählt).
- **Karten:** Editor mit Markdown oder HTML, Vorschau, Bild-Upload (auch Screenshots per
  Strg+V oder Drag & Drop), Tags, Notiz,
  Verlauf; Kartenbrowser mit Suche, Filter (Status, Tag, Unterdecks) und Massenaktionen.
- **Lernen:** Auswahl nach Decks und Status; Reihenfolge, Kartenlimit und optionales
  Zeitlimit in Minuten (zählt nur, solange die Session offen ist).
  Tastatur: Leertaste/Enter = Antwort zeigen, 1–n = bewerten, Z/Backspace = rückgängig.
  Bei der schwächsten Stufe fragt die App „Warum lag ich falsch?“. Bewertungen
  landen zuerst in einer lokalen Warteschlange und werden synchronisiert, sobald
  eine Verbindung besteht. Eine laufende Session übersteht auch einen Reload.
- **Statistik:** Statusverteilung, Aktivität der letzten 30 Tage (mit Tabellenansicht),
  Lernserie, Stand je Deck, letzte Sessions.
- **Import:** Anki `.apkg`/`.colpkg` (alte und neue Formate inkl. zstd, Cloze,
  Bilder und Audio) sowie Text/CSV. Erneutes Importieren erkennt bereits
  importierte Karten.
- **Export:** einzelnes Deck (wahlweise mit Unterdecks) oder alle Decks als Anki-Paket
  (`.apkg`, mit Bildern/Audio und Deck-Struktur; in Anki und wieder in Recall importierbar)
  oder als CSV-Tabelle. Erneuter Export aktualisiert in Anki dieselben Notizen statt sie zu
  verdoppeln. Der Lernstand wird nicht exportiert (dafür gibt es das JSON-Backup in den Einstellungen).
- **Handy:** installierbar als App (Startbildschirm, Vollbild), Bedienung per Daumen,
  automatische Synchronisation und Updates (siehe „Auf dem Handy nutzen“).
- **Einstellungen:** eigene Bewertungsskala (2–6 Stufen mit Punktwert und Farbe),
  Schwelle für „sicher“, Lern-Standards, Hell-/Dunkel-Modus, JSON-Export aller Daten.

**Bewusst nicht enthalten:** Anki-Lernverlauf und Notiztyp-CSS werden nicht
importiert; beim Löschen eines Decks bleiben die hochgeladenen Medien im Storage
liegen; kein Service Worker (die Offline-Warteschlange greift nur bei geöffneter App).

## Projektstruktur

```
supabase/schema.sql   Tabellen, RLS, Indizes, Funktionen (rate_card, undo_review,
                      card_status_counts, review_daily_stats, card_tags), Storage
src/
  i18n/               alle UI-Texte (Deutsch), zentral für spätere Übersetzungen
  lib/                Supabase-Client, Env-Prüfung, Fehler, Inhalte/Medien, Deck-Baum,
                      Einstellungen, Theme
  features/
    auth/             Login, Session
    decks/            Deck-Liste, Deck-Seite, Kartenbrowser, Karteneditor
    study/            Setup, Session-Zustand, Offline-Warteschlange, Zusammenfassung
    stats/            Statistikseite und Aktivitätsdiagramm
    import/           Anki-Parser (anki/) und Text/CSV-Import
    export/           Deck-Export als Anki-Paket oder CSV
    settings/         Skala, Standards, Export, Konto
  components/         Layout und UI-Bausteine
```

## Hinweise zur Architektur

- **HashRouter:** Routen stehen hinter `#` (`…/#/decks`), damit statische Hosts bei
  einem Reload keine 404 liefern. `base: './'` im Vite-Config macht den Build
  unabhängig vom Pfad, unter dem er ausgeliefert wird.
- **PKCE-Auth:** Magic Links kommen als `?code=…` zurück, nicht im URL-Hash, und
  kollidieren so nicht mit dem HashRouter.
- **Bewertungen** laufen über die Postgres-Funktion `rate_card`, die Review und
  Kartenstatus in einer Transaktion schreibt. Jede Review speichert den vorherigen
  Status – dadurch ist `undo_review` exakt und die Session-Zusammenfassung
  kann Verbesserungen/Verschlechterungen direkt ablesen.
- **Medien** liegen im privaten Bucket `media` unter `<user-id>/<deck-id>/…` und
  stehen im Karteninhalt als `media:<deck-id>/<datei>`. Beim Anzeigen werden sie
  in signierte URLs aufgelöst; HTML wird vorher mit DOMPurify bereinigt.
- **Offline-Warteschlange:** Jede Bewertung trägt eine `client_id`, damit doppelt
  gesendete Bewertungen serverseitig erkannt werden.
