CHRIS CLASS 3.0 — ERSTER APP-ENTWURF

ENTHALTEN
- Responsive Login- und Registrierungsoberfläche
- Supabase Auth-Anbindung
- Profil laden aus public.cc_profiles
- Anzeige für pending / rejected / suspended / approved
- Admin-Dashboard mit Benutzerübersicht
- Admin kann Schülerprofile freischalten, ablehnen und sperren
- E-Mail-Adressen werden in der Adminliste nicht abgefragt
- Liquid-Glass-inspiriertes Dark Design

DATEIEN
- index.html
- styles.css
- app.js
- config.js
- icon.svg
- manifest.webmanifest

INSTALLATION
1. Alle Dateien in das Root-Verzeichnis deines GitHub-Repositories hochladen.
2. In GitHub unter Settings > Pages den Deploy-Branch (meist main) und Ordner / (root) auswählen.
3. Die Seite über die GitHub-Pages-Adresse öffnen.
4. Supabase Authentication > URL Configuration: Site URL auf deine GitHub-Pages-Adresse setzen.
5. Unter Redirect URLs zusätzlich die genaue GitHub-Pages-Adresse eintragen.

WICHTIG
- config.js enthält die öffentliche Supabase Publishable Key. Das ist für Browser-Apps vorgesehen.
- Niemals sb_secret- oder service_role-Keys in config.js eintragen.
- Die Oberfläche ersetzt keine Supabase Row Level Security (RLS). RLS muss in Supabase aktiv bleiben.
- Admin-Aktionen funktionieren nur, wenn die vorhandenen RLS-Policies Admin-Updates auf cc_profiles erlauben.
- Für den Admin muss cc_is_admin() auf auth.uid() prüfen und die Admin-RLS-Policies müssen korrekt eingerichtet sein.
- Klassenverwaltung, Kalender, Aufgaben, Noten, Uploads, Lernflug und Lernpartner sind noch nicht implementiert.
- Dies ist ein erster lauffähiger Grundaufbau, kein fertiges Produkt. Vor Nutzung mit echten Schülerdaten müssen Datenbankregeln, Datenschutz und Freigabe durch die Schule geprüft werden.

TEST
1. Mit dem Admin-Account anmelden.
2. Admin-Dashboard sollte erscheinen.
3. Nach einem Test-Account anmelden/registrieren.
4. Der Test-Account sollte zunächst den Hinweis "Dein Zugang wird geprüft" sehen.
5. Als Admin aktualisieren und den Account freischalten.
6. Als Test-Account erneut anmelden; nach Freigabe erscheint der Schülerbereich.

Falls der Admin-Bereich "Benutzer konnten nicht geladen werden" anzeigt, liegt es wahrscheinlich an den cc_profiles SELECT-RLS-Policies. Bitte dann die Policy-Definitionen prüfen, nicht RLS deaktivieren.
