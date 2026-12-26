# LIFE TRACKER — Architettura iniziale

## Decisioni

- **Frontend:** React, TypeScript e Vite; un'unica SPA servita da Workers Static Assets.
- **Backend:** Cloudflare Worker con API sotto `/api/*`; il Worker riceve solo le route API, le altre navigazioni usano il fallback SPA.
- **Database:** D1, con migrazioni SQL versionate. `cf dev` usa un binding locale esplicito; non è configurato alcun accesso remoto.
- **Identità:** autenticazione applicativa con sessioni cookie e password hashate. Cloudflare Access è pensato soprattutto per proteggere strumenti e team, quindi non è il modello di identità del prodotto SaaS.
- **Isolamento:** tutte le righe personali hanno `user_id`. Foreign key composite e query server-side associano le risorse allo stesso proprietario; il frontend non sceglie l'identità delle query.
- **Timer:** le sessioni conservano timestamp e secondi accumulati. La durata viene ricostruita dagli orari reali; un indice parziale limita a una sessione attiva per utente e ogni sessione può produrre una sola registrazione.
- **Dati mancanti:** i valori non raccolti restano `NULL`, mai convertiti in zero nelle analytics.
- **Ora e fuso:** timestamp assoluti in UTC; il fuso IANA del profilo viene usato per raggruppare i giorni locali.

## Tabelle D1

`user`, `session`, `account` e `verification` sono il nucleo compatibile con Better Auth. `profiles`, `categories`, `activities`, `timer_sessions`, `activity_entries`, `goals` e `daily_checkins` contengono i dati LIFE TRACKER. La cancellazione dell'account elimina le righe collegate tramite `ON DELETE CASCADE`.

La prima migrazione impone limiti e intervalli, unicità del check-in giornaliero, unicità delle sessioni timer attive, una sola registrazione per sessione e indici per proprietario e data.

## Fasi

1. Fondamenta e schema dati.
2. Sistema visivo scuro, responsive e navigazione reale.
3. Autenticazione, profilo, categorie e attività persistenti.
4. Registrazioni e timer persistenti.
5. Obiettivi e check-in.
6. Analytics, export, accessibilità e controlli di sicurezza.
7. PWA e revisione finale.

Il deploy e la creazione di risorse Cloudflare remote restano esclusi finché non vengono autorizzati esplicitamente.
