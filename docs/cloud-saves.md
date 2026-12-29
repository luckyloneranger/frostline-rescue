# Cloud saves (P2-8)

Cloud sync is OFF by default. With it off, or with no provider configured, the game makes no cloud request and works fully offline.

- Code: `src/cloud/` (envelope, providers, sync engine, controller, `ui/` settings panel and strings).
- Settings: a "Cloud saves" section above Reset progress, English and Spanish (`cloud.*` keys).
- Envelope: `{ schemaVersion: 1, deviceId, updatedAt, payload, checksum }`. Unknown versions, malformed data, oversized text and checksum mismatches are rejected, and a cloud copy that cannot be read is never replaced or applied.
- Synced payload: campaign profile and the cosmetics inventory (read and written through the existing profile and cosmetics formats, so no local save format changed). Settings and the in-progress run stay on the device.
- Local record: `localStorage` keys `frostline:cloud-sync` (on/off, device id, last agreed checksum) and `frostline:cloud-backup` (a copy of this device's data taken before "Keep cloud" replaces it).
- Sync: first upload, download when only the cloud changed, upload when only this device changed, no-op when equal. When both changed, sync stops and the player picks Keep this device, Keep cloud or Keep newest. Uploads carry the revision last seen, and a changed cloud copy asks again.
- "Keep newest" uses the time this device first saw its data change (recorded at sync), compared with the cloud copy's time. A tie keeps the cloud copy.
- Providers: `AuthProvider` and `StorageProvider` interfaces. The default auth FAILS CLOSED ("not configured"). No provider SDK is bundled.
- Test seam: only a page served from `127.0.0.1` with `?cloudMock=<port>` gets the loopback test provider (`src/cloud/http-provider.ts`). Every other page gets the fail-closed default.
- Mock server: `tests/mock-cloud/server.ts`. Started by tests only, binds to `127.0.0.1` (host not configurable), free port, fake random tokens made at start.

## Operational block

A live cloud service needs a chosen provider, its sign-in and its credentials. Until then the shipped game shows "Cloud sync is not available in this version".

## Tests

`tests/unit/cloud/*`, `tests/e2e/cloud.spec.ts`.
