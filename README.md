# LIFE TRACKER

LIFE TRACKER è una piattaforma personale per monitorare attività, abitudini, tempo, obiettivi e benessere. Architettura e fasi sono descritte in [`docs/architecture.md`](docs/architecture.md).

## Prerequisiti

- Node.js 22.19 o successivo (l'ambiente rilevato ha Node.js 24.24.0)
- pnpm
- Accesso al registry npm per installare le dipendenze

## Sviluppo locale

```sh
pnpm install
pnpm dev
```

`pnpm dev` avvia `cf dev`, che esegue l'app nel runtime locale Cloudflare. Il binding D1 è configurato con `dev.remote: false` e il database locale usa un UUID dedicato alla modalità development.

Per il controllo TypeScript: `pnpm typecheck`. Per il build locale: `pnpm build`.

## Struttura

- `src/`: interfaccia React responsive.
- `worker/`: entrypoint backend Cloudflare Worker.
- `cloudflare.config.ts`: configurazione tipizzata per la CLI Cloudflare `cf`, SPA e Workers Static Assets.
- `vite.config.ts`: integrazione Vite, React e plugin Cloudflare.
- `migrations/`: migrazioni SQL versionate per D1.

Per applicare le migrazioni solo all'emulatore locale: `pnpm exec cf d1 migrations apply 00000000-0000-4000-8000-000000000001 --local`. Non usare il comando senza `--local`. Non eseguire `cf deploy` in questa fase.
