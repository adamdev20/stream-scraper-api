# stream-scraper-api

API scraper multi-provider untuk web streaming **anime (Otakudesu, Oploverz)** dan **donghua (Donghive)** yang berjalan di **Cloudflare Workers**. Project ini menyediakan endpoint JSON siap pakai untuk aplikasi frontend, sekaligus **proxy media** (`/proxy`) untuk video, iframe/player, playlist `.m3u8`, manifest DASH `.mpd`, dan gambar yang sering terkena hotlink protection, CORS, atau blokir `X-Frame-Options`/CSP.

Dibangun dengan:

- [Hono](https://hono.dev/) sebagai framework HTTP
- [Zod](https://zod.dev/) untuk validasi parameter
- [node-html-parser](https://github.com/taoqf/node-html-parser) untuk parsing HTML
- Cloudflare Workers Cache API + fallback memory cache
- TypeScript strict mode

---

## Daftar Isi

1. [Fitur Utama](#fitur-utama)
2. [Cara Kerja Singkat](#cara-kerja-singkat)
3. [Endpoint](#endpoint)
4. [Provider & Aksi](#provider--aksi)
5. [Parameter & Validasi](#parameter--validasi)
6. [Format Response](#format-response)
7. [Caching](#caching)
8. [Resilience & Transport](#resilience--transport)
9. [Proxy Media (`/proxy`)](#proxy-media-proxy)
10. [Allowlist & Referer Dinamis](#allowlist--referer-dinamis)
11. [Normalisasi & Parser](#normalisasi--parser)
12. [Error Handling & CORS](#error-handling--cors)
13. [Konfigurasi Environment](#konfigurasi-environment)
14. [Menjalankan Lokal](#menjalankan-lokal)
15. [Testing & Deployment](#testing--deployment)
16. [Menambah Provider Baru](#menambah-provider-baru)
17. [Struktur Project](#struktur-project)
18. [Batasan & Troubleshooting](#batasan--troubleshooting)

---

## Fitur Utama

### 1. Multi-provider berbasis registry
- Provider aktif saat ini: **`otakudesu`** (alias `anime`), **`donghive`** (alias `donghua`), dan **`oploverz`**.
- Semua provider mengikuti kontrak `StreamProvider` yang sama (`src/providers/types.ts`), sehingga penambahan sumber baru tidak perlu mengubah core, cache, transport, maupun route.
- Daftar provider dan aksi yang didukung bisa dicek lewat endpoint `/api/stream/providers`.

### 2. Domain sumber sepenuhnya dari environment
- Base URL Otakudesu dibaca dari `BASE_URL_OTAKUDESU`.
- Base URL Donghive dibaca dari `BASE_URL_DONGHIVE`.
- Base URL Oploverz dibaca dari `BASE_URL_OPLOVERZ`.
- Tidak ada domain sumber yang di-hardcode di logic route/parser. Jika domain sumber pindah, cukup ubah environment variable.
- Semua URL hasil parsing (`poster`, `otakudesuUrl`, `donghiveUrl`, `oploverzUrl`, `sourceUrl`, dll.) dibentuk mengikuti base URL aktif.
- Nilai fallback default hanya disimpan terpusat di `src/config/env.ts`.

### 3. Cache berlapis dengan stale fallback
- Menggunakan **Cloudflare Cache API** (`caches.default`) bila tersedia, dengan fallback **memory cache** untuk lingkungan lokal/test.
- TTL berbeda per aksi (lihat [Caching](#caching)).
- Jika pengambilan data fresh gagal (upstream error/timeout/blocked), API otomatis mengembalikan data cache terakhir yang masih dalam jendela stale **24 jam** dengan penanda `meta.stale: true` dan `meta.staleReason`.
- **Coalescing in-flight**: beberapa request bersamaan untuk cache key yang sama hanya memicu satu panggilan ke upstream (mencegah cache stampede).
- Header response `X-Cache` bernilai `HIT`, `MISS`, atau `STALE`; `Cache-Control` mengikuti TTL untuk aksi konten dan tetap `no-store` untuk aksi bertoken (`server`, `episode`) serta error.

### 4. Transport anti-blokir dengan retry & fallback proxy
- Semua request keluar melewati **satu pintu**: `src/core/transport.ts` (`transportText` dan `transportStream`).
- Header request meniru browser (User-Agent, Accept, Accept-Language, Referer, Sec-Fetch-*, Upgrade-Insecure-Requests).
- Deteksi halaman challenge/blokir upstream (mis. Cloudflare) dengan error terstruktur `UPSTREAM_BLOCKED`.
- Timeout default 9 detik, retry hingga 3 percobaan dengan exponential backoff, mendukung header `Retry-After`.
- Fallback otomatis ke upstream proxy jika `UPSTREAM_PROXY_URL` dikonfigurasi (untuk timeout, error jaringan, dan upstream blocked).

### 5. Proxy media lengkap (`/proxy`)
- Proxy **video** dan **iframe/player**: meneruskan `Range`, `If-Range`, dan `Accept`, mempertahankan status `206` serta header `Content-Range`, `Accept-Ranges`, `Content-Type`, `Content-Length`, `ETag`, `Last-Modified`.
- Mendukung playback CDN video Google (`googlevideo.com` dan subdomainnya) yang URL-nya berasal dari HTML player DesuStream dan perlu di-decode dari entitas HTML (`&amp;`) sebelum diproxy.
- Menghapus `X-Frame-Options` dan mengganti `Content-Security-Policy` upstream dengan sandbox milik proxy (`sandbox allow-scripts allow-forms allow-presentation`) agar halaman player bisa di-embed tanpa memberi origin API ke script pihak ketiga.
- Menyuntikkan CSS stabilizer (`#proxy-player-stabilizer`) ke HTML player agar elemen `<video>` memenuhi lebar container dan tidak tampak portrait sebelum metadata video siap.
- Proxy **playlist `.m3u8`**: me-rewrite semua URL segmen/sub-playlist dan atribut `URI="..."` (key, init map, dll.) agar kembali melewati `/m/`.
- Proxy **manifest DASH `.mpd`**: me-rewrite atribut `media`, `initialization`, `sourceURL`, `href`, `src`, `poster`, dan elemen `<BaseURL>` agar segmen `.m4s`/`.mp4` kembali melewati `/proxy`.
- Proxy **HTML**: me-rewrite atribut `src`/`href`/`poster` (absolut maupun relatif) agar melewati `/proxy`, men-decode HTML entity pada URL (mis. `&amp;`) sebelum membungkusnya, serta menyuntikkan `<meta name="referrer" content="no-referrer">`.
- Proxy **gambar**: mengirim `Accept` gambar yang tepat, mempertahankan `Content-Type` asli, memberi `Cache-Control` agresif, dan menyimpan/mencari Cache API—termasuk untuk URL tanpa ekstensi yang upstream-nya membalas `image/*`.
- Redirect ditangani manual per-hop (maksimal 5) dan **setiap hop divalidasi terhadap allowlist**.
- Error selalu dikembalikan sebagai JSON dengan header CORS lengkap.

### 6. Allowlist dinamis dengan wildcard
- Hostname dan subdomain dari `BASE_URL_OTAKUDESU`, `BASE_URL_DONGHIVE`, & `BASE_URL_OPLOVERZ` otomatis diizinkan.
- Host tambahan bisa diberikan lewat `ALLOWLIST_HOSTS` (dipisahkan koma), mendukung pola wildcard `*.contoh.com`.
- Hanya URL `https:` yang diizinkan.
- Host di luar allowlist → `403 FORBIDDEN_HOST` (JSON + CORS).

### 7. Referer & Origin otomatis per host
- Jika query `?referer=` kosong, proxy menentukan `Referer`/`Origin` otomatis:
  - Host `desustream.net` / `*.desustream.net` dan `desustream.com` / `*.desustream.com` serta host Otakudesu → origin Otakudesu dari env.
  - Host Donghive dan subdomainnya → origin Donghive dari env.
  - Host Oploverz, `upbolt.to`, dan `blogger.com` (termasuk subdomainnya) → origin Oploverz dari env.
- `?referer=` eksplisit tetap didukung dan divalidasi sebagai URL valid.

### 8. Normalisasi data & parser tahan perubahan
- **Judul Donghive & Oploverz** dibersihkan dari tab/newline berlebih, spasi ganda, dan segmen duplikat (termasuk pola judul yang terulang dengan sufiks episode).
- **Sinopsis** (`synopsis.paragraphList`) diekstrak dengan helper bersama `src/core/html.ts`, mendukung fallback selector dan pemisah `<br>`/baris baru.
- **Placeholder episode Otakudesu** (`pembatas-episode-*`, mis. divider "Episode 1–900 dalam proses") difilter dari `episodeList` sehingga tidak muncul sebagai episode yang tidak bisa dibuka.
- **Daftar episode Oploverz** dideduplikasi berdasarkan `episodeId`, dan mirror base64 (`<iframe src=...>`) didecode menjadi URL https.
- Field URL dinormalisasi menjadi absolut berdasarkan base URL aktif, dengan alias kompatibilitas (`sourceUrl`, `otakudesuUrl`/`donghiveUrl`/`oploverzUrl`).
- Respons menyertakan field `legacy` di level atas (`pagination`, `query`, `genreId`) agar kompatibel dengan client lama.

### 9. Validasi input & CORS menyeluruh
- Semua parameter divalidasi dengan Zod: tipe, rentang `page`, path traversal (`..`), parameter wajib.
- Mendukung `GET` dan `POST` (JSON atau `application/x-www-form-urlencoded`) untuk endpoint stream.
- Semua response—termasuk `4xx`, `5xx`, `403`, `404`, error tak terduga, dan preflight `OPTIONS`—membawa header CORS lengkap.

### 10. Kompatibilitas endpoint lama
- Route utama per provider: `/api/otakudesu/:action`, `/api/donghive/:action`, dan `/api/oploverz/:action`.
- Pengelompokan/alias lama `/api/anime/:action` (Otakudesu) dan `/api/donghua/:action` (Donghive) tetap tersedia.
- Alias proxy gambar lama `/api/stream/donghua/image`, `/api/stream/donghive/image`, `/api/donghua/image` tetap berfungsi.

---

## Cara Kerja Singkat

```
Client
  │
  ▼
Hono app (src/index.ts)
  ├─ CORS middleware global (termasuk OPTIONS 204)
  ├─ /health, /api/health
  ├─ /proxy ................. proxy media + rewrite m3u8/HTML + cache gambar
  └─ /api/stream/... ........ validasi Zod → cache → provider.execute()
                                   │
                                   ▼
                         Provider (Otakudesu / Donghive / Oploverz)
                                   │
                                   ▼
                         src/core/transport.ts
                         (retry, timeout, anti-blokir, fallback proxy)
                                   │
                                   ▼
                              Upstream web
```

---

## Endpoint

Base URL contoh: `https://<domain-anda>` (lokal: `http://localhost:8787`).

| Method | Path | Deskripsi |
| --- | --- | --- |
| `GET` | `/` | Info service, versi, daftar provider, dan endpoint utama |
| `GET` | `/health`, `/api/health` | Health check + daftar provider, base URL aktif, jumlah host allowlist, status upstream proxy |
| `GET` | `/api/stream/providers` | Daftar provider lengkap (id, nama, deskripsi, alias, baseUrl, actions) |
| `GET` | `/api/stream/:provider/:action` | Endpoint dinamis untuk semua provider & aksi |
| `POST` | `/api/stream/:provider/:action` | Sama seperti di atas, parameter boleh dikirim via body JSON/form |
| `GET` | `/api/otakudesu/:action` | Route utama provider `otakudesu` |
| `POST` | `/api/otakudesu/:action` | Route utama provider `otakudesu`, parameter boleh via body JSON/form |
| `GET` | `/api/donghive/:action` | Route utama provider `donghive` |
| `POST` | `/api/donghive/:action` | Route utama provider `donghive`, parameter boleh via body JSON/form |
| `GET` | `/api/oploverz/:action` | Route utama provider `oploverz` |
| `POST` | `/api/oploverz/:action` | Route utama provider `oploverz`, parameter boleh via body JSON/form |
| `GET` | `/api/anime/:action` | Alias pengelompokan untuk provider `otakudesu` |
| `POST` | `/api/anime/:action` | Alias pengelompokan untuk provider `otakudesu` |
| `GET` | `/api/donghua/:action` | Alias pengelompokan untuk provider `donghive` |
| `POST` | `/api/donghua/:action` | Alias pengelompokan untuk provider `donghive` |
| `GET` | `/proxy?url=...&referer=...` | Proxy video/iframe/gambar/playlist `.m3u8`/manifest `.mpd`/HTML |
| `GET` | `/api/stream/donghua/image` | Alias proxy gambar (selalu mode gambar) |
| `GET` | `/api/stream/donghive/image` | Alias proxy gambar (selalu mode gambar) |
| `GET` | `/api/donghua/image` | Alias proxy gambar (selalu mode gambar) |
| `OPTIONS` | `*` | Preflight CORS → `204` + `Access-Control-Max-Age: 86400` |

Contoh pemanggilan:

```bash
# Info service
curl https://<domain-anda>/

# Health check
curl https://<domain-anda>/health

# Daftar provider
curl https://<domain-anda>/api/stream/providers

# Home Otakudesu
curl "https://<domain-anda>/api/otakudesu/home"

# Home Otakudesu via pengelompokan lama
curl "https://<domain-anda>/api/anime/home"

# Home Donghive
curl "https://<domain-anda>/api/donghive/home"

# Home Donghive via pengelompokan lama
curl "https://<domain-anda>/api/donghua/home"

# Home Oploverz
curl "https://<domain-anda>/api/oploverz/home"

# Cari anime Otakudesu
curl "https://<domain-anda>/api/otakudesu/search?q=tokyo%20revengers"

# Detail anime Otakudesu
curl "https://<domain-anda>/api/otakudesu/detail?id=tokyo-revs-sanhen-sub-indo"

# Detail donghua Donghive (id = slug)
curl "https://<domain-anda>/api/donghive/detail?id=warriors-brisk-in-snow-episode-04-subtitle-indonesia"

# Detail anime Oploverz (id = slug seri atau slug episode)
curl "https://<domain-anda>/api/oploverz/detail?id=one-piece"

# Episode, lalu server Otakudesu
curl "https://<domain-anda>/api/otakudesu/episode?id=tkrvgs-s4-episode-12-sub-indo"
curl "https://<domain-anda>/api/otakudesu/server?id=<SERVER_ID>"

# Episode & server Oploverz
curl "https://<domain-anda>/api/oploverz/episode?id=one-piece-episode-1180-subtitle-indonesia"
curl "https://<domain-anda>/api/oploverz/server?id=<SERVER_ID>"

# POST JSON (parameter juga bisa lewat query)
curl -X POST "https://<domain-anda>/api/otakudesu/detail" \
  -H "Content-Type: application/json" \
  -d '{"id":"tokyo-revs-sanhen-sub-indo"}'

# Proxy video/iframe desustream
curl "https://<domain-anda>/proxy?url=https%3A%2F%2Fdesustream.net%2Fdstream%2Fodcdn%2F%3Fid%3D..."

# Proxy gambar
curl "https://<domain-anda>/proxy?url=https%3A%2F%2Fdonghive.vip%2Fwp-content%2Fuploads%2F2026%2F12%2FWarriors-Brisk-in-Snow-768x1152.jpg"
```

---

## Provider & Aksi

### Ringkasan provider

| Provider | ID | Pengelompokan URL | Base URL env | Sumber |
| --- | --- | --- | --- | --- |
| Otakudesu | `otakudesu` | `anime` | `BASE_URL_OTAKUDESU` | Streaming anime subtitle Indonesia |
| Donghive | `donghive` | `donghua` | `BASE_URL_DONGHIVE` | Streaming donghua subtitle Indonesia |
| Oploverz | `oploverz` | - | `BASE_URL_OPLOVERZ` | Streaming anime subtitle Indonesia |

### Aksi Otakudesu

| Aksi | Parameter wajib | Parameter opsional | Keterangan |
| --- | --- | --- | --- |
| `home` | - | `page` | Home: daftar `ongoing` dan `completed` |
| `ongoing` | - | `page` | Daftar anime ongoing + `pagination` |
| `completed` | - | `page` | Daftar anime completed + `pagination` |
| `schedule` | - | `page` | Jadwal rilis |
| `search` | `q` (atau `query`/`s`) | `page` | Pencarian anime |
| `detail` | `id` (atau `animeId`/`slug`) | `page` | Detail anime + `synopsis.paragraphList`, episode, rekomendasi |
| `episode` | `id` (atau `episodeId`/`slug`) | `page` | Detail episode, server, download, serta nonce/session untuk resolve server |
| `server` | `id` (atau `serverId`) | - | Resolve `serverId` menjadi URL stream (tidak di-cache) |
| `genre` | `id` (atau `genreId`) | `page` | Daftar anime per genre + `pagination` |
| `genres` | - | `page` | Daftar semua genre |
| `list` | - | `page` | Daftar semua anime |
| `batch` | `id` (atau `batchId`) | `page` | Detail batch download |

### Aksi Donghive

| Aksi | Parameter wajib | Parameter opsional | Keterangan |
| --- | --- | --- | --- |
| `home` | - | `page` | Home: daftar `ongoing` dan `completed` (TTL lebih pendek: 180 detik) |
| `ongoing` | - | `page` | Daftar donghua ongoing + `pagination` |
| `completed` | - | `page` | Daftar donghua completed + `pagination` |
| `schedule` | - | `page` | Jadwal rilis |
| `search` | `q` (atau `query`/`s`) | `page` | Pencarian donghua + `pagination` |
| `detail` | `id` (atau `animeId`/`slug`) | `page` | Detail donghua + `synopsis.paragraphList`, episode, rekomendasi |
| `episode` | `id` (atau `episodeId`/`slug`) | `page` | Detail episode, server, download |
| `server` | `id` (atau `serverId`) | - | Info server dari `serverId` |

### Aksi Oploverz

| Aksi | Parameter wajib | Parameter opsional | Keterangan |
| --- | --- | --- | --- |
| `home` | - | `page` | Home: daftar `ongoing` dan `completed` (diambil dari halaman listing `/anime/?status=...&order=update`) |
| `ongoing` | - | `page` | Daftar anime ongoing + `pagination` |
| `completed` | - | `page` | Daftar anime completed + `pagination` |
| `schedule` | - | `page` | Jadwal rilis per hari dari `/jadwal-rilis/` |
| `search` | `q` (atau `query`/`s`) | `page` | Pencarian anime + `pagination` |
| `detail` | `id` (atau `animeId`/`slug`) | `page` | Detail anime + `synopsis.paragraphList`, episode, rekomendasi; slug episode otomatis diarahkan ke seri induknya |
| `episode` | `id` (atau `episodeId`/`slug`) | `page` | Detail episode, mirror server, download per format/quality |
| `server` | `id` (atau `serverId`) | - | Decode `serverId` menjadi URL mirror https yang lolos allowlist |
| `genre` | `id` (atau `genreId`) | `page` | Daftar anime per genre + `pagination` |
| `genres` | - | `page` | Daftar genre dari filter `/anime/list-mode/` |
| `list` | - | `page` | Daftar semua anime dikelompokkan per huruf |

> Catatan: provider akan mengembalikan `ACTION_NOT_SUPPORTED` (404) jika aksi tidak tersedia untuk provider tersebut. Oploverz tidak memiliki aksi `batch`.

---

## Parameter & Validasi

- **Query string** digunakan untuk `GET`.
- Untuk `POST`, parameter diambil dari query string lalu digabung dengan body:
  - `application/json` (harus object)
  - `application/x-www-form-urlencoded`
- **`page`**: bilangan bulat `1`–`10000`, default `1`. Nilai kosong dianggap default.
- **`q` / `query` / `s`**: alias untuk kata kunci pencarian; minimal satu harus berisi teks.
- **`id` / `animeId` / `slug` / `episodeId` / `serverId` / `genreId` / `batchId`**: alias sesuai aksi. Leading/trailing slash dibersihkan.
- **Keamanan input**: path traversal (`..` atau `\`) ditolak dengan `400 VALIDATION_ERROR` pada aksi yang memakai ID.
- **`url` proxy**: wajib URL valid dan mengarah ke `https:` host yang ada di allowlist.
- **`referer` proxy**: opsional URL valid; jika kosong, referer/Origin ditentukan otomatis.

Jika validasi gagal:

```json
{
  "ok": false,
  "status": false,
  "source": null,
  "data": null,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Parameter permintaan tidak valid",
    "details": {
      "issues": [
        { "path": "q", "message": "Parameter query \"q\" wajib diisi" }
      ]
    }
  },
  "meta": {
    "provider": "otakudesu",
    "action": "search",
    "timestamp": "2026-12-18T22:47:40.489Z"
  }
}
```

---

## Format Response

### Sukses

Semua endpoint JSON mengembalikan envelope yang konsisten:

```json
{
  "ok": true,
  "status": true,
  "source": "otakudesu",
  "data": { "...": "..." },
  "error": null,
  "meta": {
    "provider": "otakudesu",
    "action": "detail",
    "cacheTtl": 600,
    "cached": false,
    "stale": false,
    "fetchedAt": "2026-12-18T22:45:37.457Z"
  }
}
```

Field `meta` yang umum:

| Field | Arti |
| --- | --- |
| `provider` | ID provider yang diproses |
| `action` | Aksi yang dipanggil |
| `cacheTtl` | TTL cache dalam detik (`0` = tidak di-cache) |
| `cached` | `true` jika data berasal dari cache |
| `stale` | `true` jika data cache lama dipakai karena upstream gagal |
| `staleReason` | Kode error penyebab fallback stale (jika `stale: true`) |
| `fetchedAt` | Waktu data diambil/di-cache (ISO 8601) |
| `nonceCached` | Penanda khusus Otakudesu untuk session/nonce |

Header tambahan:

- `Content-Type: application/json; charset=utf-8`
- `Cache-Control`:
  - Aksi konten (`home`, `detail`, `ongoing`, dll.): `public, max-age=<TTL>, stale-while-revalidate=<min(TTL, 300)>`
  - Aksi bertoken (`server`, `episode`): `no-store`
  - Response error: `no-store`
- `X-Cache: HIT | MISS | STALE` (khusus endpoint stream)
- Header CORS lengkap

### Kompatibilitas `legacy`

Untuk mempertahankan kontrak client lama, sebagian aksi menambahkan field di **level atas** response (di luar `data`), misalnya:

- `pagination` pada `ongoing`, `completed`, `genre`, `search` (jika tersedia dari provider)
- `query` pada `search`
- `genreId` pada `genre`

### Error

```json
{
  "ok": false,
  "status": false,
  "source": "otakudesu",
  "data": null,
  "error": {
    "code": "FORBIDDEN_HOST",
    "message": "Host target tidak diizinkan oleh ALLOWLIST_HOSTS",
    "details": {
      "hostname": "example.com",
      "protocol": "https:"
    }
  },
  "meta": {
    "timestamp": "2026-12-18T22:47:40.489Z"
  }
}
```

Kode error utama:

| Kode | HTTP | Kapan muncul |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | Parameter tidak valid / wajib tidak diisi |
| `BAD_REQUEST` | 400 | Permintaan tidak valid dari provider |
| `FORBIDDEN_HOST` | 403 | Host target proxy tidak diizinkan / bukan URL valid |
| `RATE_LIMITED` | 429 | Rate limit per IP terlampaui; cek header `Retry-After` |
| `ENDPOINT_NOT_FOUND` | 404 | Route tidak ada |
| `PROVIDER_NOT_FOUND` | 404 | Provider tidak terdaftar |
| `ACTION_NOT_SUPPORTED` | 404 | Aksi tidak didukung provider |
| `UPSTREAM_NOT_FOUND` | 404 | Sumber mengembalikan HTTP 404 |
| `INTERNAL_ERROR` | 500 | Kesalahan tak terduga di server |
| `PARSE_FAILED` | 502 | Gagal mem-parsing halaman sumber |
| `NONCE_FAILED` | 502 | Gagal mendapatkan nonce/session Otakudesu |
| `UPSTREAM_BLOCKED` | 502 | Upstream memblokir/challenge atau respons tidak sesuai |
| `UPSTREAM_ERROR` | 502 | Upstream HTTP error / gagal konek |
| `UPSTREAM_RATE_LIMITED` | 503 | Upstream HTTP 429 setelah retry |
| `UPSTREAM_TIMEOUT` | 504 | Upstream tidak merespons dalam batas waktu |

---

## Caching

Cache key dibentuk dari `provider + action + parameter` yang sudah diurutkan, sehingga variasi urutan query tidak memecah cache.

TTL default per aksi:

| Aksi | TTL (detik) |
| --- | --- |
| `home` (Donghive) | 180 |
| `home` | 300 |
| `ongoing` | 300 |
| `completed` | 600 |
| `schedule` | 1800 |
| `search` | 120 |
| `detail` | 600 |
| `episode` | 90 |
| `server` | 0 (tidak di-cache) |
| `genre` | 300 |
| `genres` | 3600 |
| `list` | 3600 |
| `batch` | 1800 |

Perilaku penting:

- **Cache API + memory fallback**: di Cloudflare Workers memakai `caches.default`; saat tidak tersedia (mis. test lokal) memakai `Map` di memori.
- **Stale fallback 24 jam**: jika data sudah kedaluwarsa tetapi pengambilan fresh gagal, data cache lama dikembalikan dengan `meta.cached: true`, `meta.stale: true`, dan `meta.staleReason`.
- **Coalescing in-flight**: request bersamaan dengan cache key sama berbagi satu promise loader, sehingga upstream hanya dipanggil sekali.
- **`server` tidak di-cache** karena token/nonce sumber bersifat sementara. `episode` tetap memakai cache internal 90 detik, tetapi response-nya `no-store` di browser/CDN karena berisi `serverId` bertoken.
- **Cache browser/CDN untuk aksi konten**: response `detail`, `home`, `ongoing`, dan aksi konten lain membawa `Cache-Control: public, max-age=<TTL>` agar navigasi berulang tidak selalu memanggil API.
- **`/health`** mengembalikan `Cache-Control: public, max-age=300, stale-while-revalidate=600`.
- Simpan ke Cache API memakai `waitUntil` bila ExecutionContext tersedia agar tidak memperlambat response.

---

## Rate Limiting

Rate limit per IP aktif secara default, tanpa perlu API key (API ini publik). Implementasinya di `src/core/rate-limit.ts` dan dipasang sebagai middleware global di `src/index.ts`.

Cara kerja:

- **Fixed window** berdasarkan IP client dari header `CF-Connecting-IP` (fallback `X-Forwarded-For`, lalu `X-Real-IP`).
- **Dua bucket terpisah**:
  - JSON API (`/api/...`, `/health`, `/`): default **180 request / 60 detik**.
  - Media proxy (`/proxy`, alias `.../image`): default **900 request / 60 detik**, karena satu halaman bisa memuat puluhan poster/video segment.
- **Counter di Cache API** (`caches.default`) sehingga berlaku lintas isolate dalam satu colo; jika tidak tersedia (test lokal/Node) memakai `Map` di memori.
- **Fail-open**: bila penyimpanan counter error, request tetap dilayani.
- **Preflight `OPTIONS`** tidak dihitung.

Header response:

| Header | Arti |
| --- | --- |
| `X-RateLimit-Limit` | Kuota bucket pada jendela saat ini |
| `X-RateLimit-Remaining` | Sisa kuota |
| `X-RateLimit-Reset` | Epoch detik saat kuota di-reset |

Saat kuota habis, API membalas `429` dengan envelope `RATE_LIMITED`; `error.details` berisi `bucket`, `limit`, `retryAfterSeconds`, dan `resetAt`, disertai header `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining: 0`, serta `X-RateLimit-Reset`.

Catatan: counter berbasis Cache API bersifat *eventually consistent* dan per-colo, jadi ini proteksi penyalahgunaan kasar, bukan kuota billing yang presisi. Jika nanti perlu limit global yang akurat, tambahkan binding KV/Durable Object.

## Resilience & Transport

Semua request keluar (scraping halaman, nonce, resolve server, proxy media) melewati `src/core/transport.ts`.

Fitur transport:

- **Satu pintu fetch**: tidak ada pemanggilan `fetch()` langsung di route/provider.
- **Header browser realistis**:
  - `User-Agent` Chrome/Edge Windows
  - `Accept`, `Accept-Language: id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7`
  - `Referer` sesuai konteks provider
  - `Sec-Fetch-Site`, `Sec-Fetch-Mode`, `Sec-Fetch-Dest`, `Sec-Fetch-User`, `Upgrade-Insecure-Requests`
- **Timeout & retry**:
  - Timeout default 9 detik.
  - Maksimal 3 percobaan.
  - Retry untuk timeout, error jaringan, HTTP 429, dan status 5xx (termasuk `503` sementara).
  - Exponential backoff mulai 300 ms (maks 2500 ms) dan menghormati `Retry-After` (maks 5000 ms).
- **Deteksi challenge/blokir**: status/header/body upstream diperiksa; status `403`, header `cf-mitigated`, atau teks challenge (`Just a moment...`, `Attention Required`, `cf-chl-`, dll.) memicu `UPSTREAM_BLOCKED` tanpa retry. `503` tanpa indikasi challenge tidak dianggap blokir dan di-retry seperti error sementara lainnya.
- **Fallback upstream proxy** (opsional):
  - Aktif jika `UPSTREAM_PROXY_URL` diisi.
  - Mendukung placeholder `{url}` atau menambahkan query `?url=`.
  - Mengirim header `X-Target-Url` dan `Authorization: Bearer <UPSTREAM_PROXY_TOKEN>` bila token diisi.
  - Fallback dipicu untuk error jaringan, timeout, dan upstream blocked (bukan untuk error HTTP 4xx/5xx biasa).
  - Jika fallback juga gagal, error dibungkus dengan pesan yang jelas dan `viaProxy: true`.
- **Mode redirect manual** untuk proxy media: transport mengembalikan response 3xx agar route proxy bisa memvalidasi setiap `Location` terhadap allowlist.

---

## Proxy Media (`/proxy`)

**Otomatis:** `poster`, `defaultStreamingUrl`, dan `url` pada aksi `server` dikembalikan sebagai link `/m/<token>` siap pakai. Isi playlist, manifest, dan HTML player juga ditulis ulang ke `/m/`. URL dengan fragment `#` atau host di luar allowlist dikembalikan apa adanya. Link download dan `sourceUrl` tidak diubah.

Set secret `MEDIA_SECRET` (`npx wrangler secret put MEDIA_SECRET`) agar token terenkripsi. Tanpa secret, token hanya base64 dan masih bisa dibaca. Mengganti secret membuat link lama tidak berlaku. `/proxy?url=` tetap tersedia untuk link lama.

Kode proxy ada di `src/proxy/`.

### Query parameter

| Parameter | Wajib | Keterangan |
| --- | --- | --- |
| `url` | Ya | URL target (`https:` dan host harus lolos allowlist) |
| `referer` | Tidak | Override Referer; `Origin` diambil dari origin referer tersebut |

Jika `referer` kosong, `Referer` dan `Origin` ditentukan otomatis berdasarkan host target:

| Host target | Origin/Referer otomatis |
| --- | --- |
| `desustream.net`, `*.desustream.net`, `desustream.com`, `*.desustream.com`, `filedon.co`, `*.filedon.co`, `abyssplayer.com`, `*.abyssplayer.com`, `abyss.to`, `*.abyss.to`, `iamcdn.net`, `*.iamcdn.net`, `acefile.co`, `*.acefile.co` | Origin `BASE_URL_OTAKUDESU` |
| Host/Subdomain `BASE_URL_OTAKUDESU` | Origin `BASE_URL_OTAKUDESU` |
| `morencius.com`, `*.morencius.com`, `myvidplay.com`, `*.myvidplay.com`, `playmogo.com`, `*.playmogo.com`, `dailymotion.com`, `*.dailymotion.com`, `dmcdn.net`, `*.dmcdn.net`, `dm-event.net`, `*.dm-event.net`, `d.tube`, `*.d.tube`, `odysee.com`, `*.odysee.com`, `odycdn.com`, `*.odycdn.com`, `doodstream.com`, `*.doodstream.com`, `doodcdn.io`, `*.doodcdn.io`, `dood.video`, `*.dood.video`, `imgds.net`, `*.imgds.net`, `sxlzbz.com`, `*.sxlzbz.com`, `antsyunboned.com`, `*.antsyunboned.com`, `cloudatacdn.com`, `*.cloudatacdn.com`, `pixibay.cc`, `*.pixibay.cc` | Origin `BASE_URL_DONGHIVE` |
| Host/Subdomain `BASE_URL_DONGHIVE` | Origin `BASE_URL_DONGHIVE` |
| `upbolt.to`, `*.upbolt.to`, `blogger.com`, `*.blogger.com`, `vik1ngf1le.online`, `*.vik1ngf1le.online`, `oploverz.xin`, `*.oploverz.xin`, `vikingfile.com`, `*.vikingfile.com` | Origin `BASE_URL_OPLOVERZ` |
| Host/Subdomain `BASE_URL_OPLOVERZ` | Origin `BASE_URL_OPLOVERZ` |
| Host lain di allowlist (mis. subresource Google/Cloudflare/Dood CDN) | Origin host target itu sendiri |

### Deteksi jenis target

Route proxy mengklasifikasikan target menjadi:

- **Gambar** — path berekstensi gambar (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.avif`, `.svg`, `.ico`, `.bmp`), atau request dengan `Accept: image/*`, atau lewat alias route `/image`.
- **Video** — path berekstensi `.mp4`, `.webm`, `.mkv`, `.m3u8`, `.mpd`, `.m4s`, `.ts`, `.m4v`.
- **Dokumen/HTML** — selain di atas.

### Proxy gambar

- Mengirim `Accept: image/avif,image/webp,image/apng,image/*,*/*;q=0.8`.
- Mempertahankan `Content-Type` asli dari upstream (mis. `image/jpeg`).
- Header cache:
  ```
  Cache-Control: public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800
  ```
- Menyimpan response `200` ke Cache API dengan key `url + referer`.
- Target non-video tanpa ekstensi gambar (mis. endpoint poster dinamis) juga memakai cache gambar yang sama selama respons upstream bertipe `image/*`.
- Response dari cache memiliki `X-Cache: HIT`; dari upstream `X-Cache: MISS`.
- Jika upstream membalas HTML untuk permintaan gambar (indikasi hotlink/block), proxy mengembalikan error JSON `UPSTREAM_BLOCKED` (`reason: image-html-response`).
- Error apa pun tetap berupa JSON dan membawa header CORS.

### Proxy video, iframe, dan streaming

- Meneruskan header dari client:
  - `Range`
  - `If-Range`
  - `Accept`
- Mengirim `Origin` dan `Referer` yang sesuai.
- Mempertahankan dari upstream:
  - Status (termasuk `206 Partial Content`)
  - `Content-Type`
  - `Content-Length`
  - `Content-Range`
  - `Accept-Ranges`
  - `Last-Modified`
  - `ETag`
- **Tidak** meneruskan `X-Frame-Options` dari upstream.
- Mengganti `Content-Security-Policy` upstream dengan `sandbox allow-scripts allow-forms allow-presentation` (tanpa `allow-same-origin`) sehingga player tetap dapat di-embed tanpa script pihak ketiga berjalan atas origin API.
- Menyuntikkan `<style id="proxy-player-stabilizer">` ke dokumen HTML yang memuat elemen `<video>` agar video mengisi lebar container dengan rasio asli.
- Menambahkan `X-Proxy-Upstream-Status`, `X-Cache`, `X-Content-Type-Options: nosniff`, dan header CORS.

### Rewrite playlist `.m3u8`

Jika response adalah `.m3u8` (berdasarkan `Content-Type` mpegurl atau ekstensi URL), semua baris URL dan atribut `URI="..."`/`URI='...'` di-rewrite menjadi:

```
/proxy?url=<URL_ABSOLUT>&referer=<REFERER>
```

URL relatif di-resolve terhadap URL upstream final. Baris komentar/`#EXT...` tanpa atribut `URI` dibiarkan apa adanya.

### Rewrite manifest DASH `.mpd`

Jika response adalah manifest DASH (berdasarkan `Content-Type` `dash+xml` atau ekstensi URL `.mpd`), proxy me-rewrite:

- atribut `media`, `initialization`, `sourceURL`, `href`, `src`, dan `poster` menjadi `/m/<token>`,
- elemen `<BaseURL>...</BaseURL>` menjadi URL `/m/<token>`.

URL relatif di-resolve terhadap `<BaseURL>` (jika ada) atau URL manifest final. Response memakai `Content-Type: application/dash+xml` bila upstream tidak mengirim tipe XML.

### Rewrite HTML

Jika response berupa HTML/XHTML (bukan gambar), proxy:

- Me-rewrite atribut `src`, `href`, dan `poster` (absolut maupun relatif) menjadi `/m/<token>`.
- Men-decode HTML entity pada URL (`&amp;`, entitas numerik) sebelum di-rewrite, sehingga URL CDN bertanda tangan seperti `googlevideo.com` tetap valid setelah dibungkus `/proxy`.
- Tidak mengubah nilai yang diawali `#`, `data:`, `blob:`, `javascript:`, `mailto:`, `tel:`, `about:`, atau sudah berupa `/proxy?...`.
- Menyuntikkan `<meta name="referrer" content="no-referrer">` bila belum ada.
- Menyuntikkan CSS stabilizer `<style id="proxy-player-stabilizer">` bila dokumen memuat elemen `<video>`.
- Mempertahankan status dan `Content-Type` upstream, dengan `Cache-Control: public, max-age=300`.

### Redirect aman

- Redirect upstream diikuti manual hingga maksimal **5 hop**.
- Setiap `Location` di-resolve terhadap URL sebelumnya lalu **divalidasi ulang** dengan allowlist dan wajib `https:`.
- Redirect tanpa `Location`, `Location` tidak valid, melebihi batas, atau keluar allowlist akan menghasilkan error JSON.

---

## Allowlist & Referer Dinamis

Implementasi di `src/config/allowlist.ts`.

Allowlist otomatis berisi:

1. Hostname `BASE_URL_OTAKUDESU` + `*.hostname`
2. Hostname `BASE_URL_DONGHIVE` + `*.hostname`
3. Hostname `BASE_URL_OPLOVERZ` + `*.hostname`
4. Semua entri `ALLOWLIST_HOSTS` (dipisahkan koma), masing-masing bisa berupa:
   - host persis, mis. `desustream.net`
   - wildcard subdomain, mis. `*.desustream.net` (cocok untuk semua subdomain, tidak termasuk root domain)

Aturan tambahan:

- Hanya protokol `https:` yang diizinkan.
- Pencocokan hostname case-insensitive dan mengabaikan trailing dot.
- Host di luar allowlist → `403 FORBIDDEN_HOST` dengan JSON + CORS.

Nilai default di `wrangler.jsonc` saat ini:

```jsonc
"ALLOWLIST_HOSTS": "otakudesu.show,otakudesu.cloud,otakudesu.best,donghive.vip,donghub.vip,www.donghive.vip,oploverz.am,oploverz.xin,*.oploverz.xin,desustream.com,*.desustream.com,desustream.net,*.desustream.net,1.bp.blogspot.com,*.bp.blogspot.com,cdn.odcloud.net,*.odcloud.net,filedon.co,*.filedon.co,googlevideo.com,*.googlevideo.com,upbolt.to,*.upbolt.to,wp.com,*.wp.com,blogger.com,*.blogger.com,acefile.co,*.acefile.co,vik1ngf1le.online,*.vik1ngf1le.online,vikingfile.com,*.vikingfile.com,dailymotion.com,*.dailymotion.com,dmcdn.net,*.dmcdn.net,dm-event.net,*.dm-event.net,mega.nz,*.mega.nz,morencius.com,*.morencius.com,odysee.com,*.odysee.com,odycdn.com,*.odycdn.com,d.tube,*.d.tube,abyssplayer.com,*.abyssplayer.com,abyss.to,*.abyss.to,iamcdn.net,*.iamcdn.net,myvidplay.com,*.myvidplay.com,playmogo.com,*.playmogo.com,doodstream.com,*.doodstream.com,doodcdn.io,*.doodcdn.io,dood.video,*.dood.video,imgds.net,*.imgds.net,sxlzbz.com,*.sxlzbz.com,antsyunboned.com,*.antsyunboned.com,cloudatacdn.com,*.cloudatacdn.com,pixibay.cc,*.pixibay.cc,d2pf0ys5xus6n.cloudfront.net,cdnjs.cloudflare.com,challenges.cloudflare.com,static.cloudflareinsights.com,fonts.googleapis.com,fonts.gstatic.com,www.google.com,www.gstatic.com,chrome.google.com,imasdk.googleapis.com,youtube.googleapis.com,video.google.com,i9.ytimg.com,cdn.jsdelivr.net,unpkg.com,www.googletagmanager.com,mc.yandex.ru,narrow-wilson.s3.eu-west-par.io.cloud.ovh.net"
```

> Jika menemukan host CDN/poster/player baru yang diblokir `FORBIDDEN_HOST`, cukup tambahkan host/pattern tersebut ke `ALLOWLIST_HOSTS` (env/wrangler), tanpa mengubah kode logic.

---

## Normalisasi & Parser

### Aturan umum
- Semua URL gambar/halaman dinormalisasi menjadi absolut terhadap base URL aktif provider.
- Field alias `sourceUrl` ditambahkan di samping `otakudesuUrl` / `donghiveUrl` / `oploverzUrl` untuk memudahkan konsumen generik.
- `synopsis` selalu berbentuk:
  ```json
  { "paragraphList": ["paragraf 1", "paragraf 2"] }
  ```
  Paragraf kosong dibuang.

### Donghive
- **Normalisasi judul**: menghapus tab/newline berlebih, merapikan spasi ganda, memecah segmen berulang, dan membuang sufiks episode saat mendeteksi duplikasi sehingga judul seperti `Judul\t\t\tJudul` menjadi `Judul`.
- Diterapkan pada card home/ongoing/completed/search, rekomendasi, dan judul terkait.
- **Sinopsis**: menggunakan helper `extractParagraphList` di `src/core/html.ts` dengan beberapa fallback selector dan pemisah `<br>`/baris baru.
- **Detail**: mendukung dua pola URL (`/:slug/` dan fallback `/anime/:slug/` jika 404).

### Otakudesu
- **Detail**: `synopsis.paragraphList` diekstrak dengan helper yang sama (toleran terhadap variasi markup).
- **Episode & server**:
  - Mengambil action video/nonce dari halaman episode.
  - Mengelola session/nonce dengan cache ber-TTL (5 menit, dengan skew 30 detik).
  - `serverId` di-resolve melalui session aktif menjadi URL stream final.
  - Entri placeholder `pembatas-episode-*` pada daftar episode difilter di normalizer agar tidak dikirim ke client.
- **Poster**: dinormalisasi dengan base URL aktif.
- **Batch**: daftar download dan URL dinormalisasi.

### Oploverz
- **Judul**: dibersihkan dari tab/newline, spasi ganda, dan segmen duplikat (mis. `.tt` dan `h2` berisi judul yang sama).
- **Home**: mengambil halaman listing ongoing dan completed agar bentuk `data.ongoing` / `data.completed` sama dengan provider lain.
- **Detail**: mem-parsing `.animefull`, `.spe`, `.genxed`, sinopsis `.synp .entry-content`, `.eplister li` (dideduplikasi berdasarkan `episodeId`), dan kartu rekomendasi. Jika `id` berupa slug episode, halaman episode dibuka lalu diarahkan ke halaman seri induknya (`requestedEpisodeId` dipertahankan).
- **Episode**: `select.mirror option` berisi base64 `<iframe src=...>` yang di-decode menjadi URL mirror https; `serverId` memakai payload base64url `{ url, title }` dan divalidasi allowlist saat `/server`. Download dikelompokkan per format + quality (mis. `mkv 480p`) dengan daftar host (`GD`, `VIKING`, dll.).
- **Genre & daftar**: `genres` diambil dari filter `.quickfilter input[name="genre[]"]` pada `/anime/list-mode/`; `list` mem-parsing grup `.soralist .blix` dan tautan `a.series`.
- **Pagination**: mendukung `.pagination` (search, genre) dan `.hpage` (listing ongoing/completed).
- **Proxy**: host mirror Oploverz (`upbolt.to`, `blogger.com`), host download/redirect (`vik1ngf1le.online` → `oploverz.xin`, `vikingfile.com`), dan poster WordPress (`*.wp.com`) sudah masuk contoh allowlist; referer/origin host mirror & redirect dipetakan ke origin `BASE_URL_OPLOVERZ`.

---

## Error Handling & CORS

### Header CORS

Diterapkan pada **semua** response (sukses, error, preflight, not found, error tak terduga):

```
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Allow-Headers: Content-Type, Accept, Authorization, Range, If-Range
Access-Control-Expose-Headers: Content-Range, Accept-Ranges, Content-Length, Content-Type
```

Preflight `OPTIONS` mengembalikan `204 No Content` dengan tambahan:

```
Access-Control-Max-Age: 86400
```

Karena `Content-Range`, `Accept-Ranges`, `Content-Length`, dan `Content-Type` di-expose, browser dapat membaca metadata streaming/range tanpa terkena error CORS.

### Middleware & handler
- `app.notFound` mengembalikan JSON `404 ENDPOINT_NOT_FOUND` + CORS.
- `app.onError` membungkus semua error ke envelope JSON + CORS; error tak dikenal dicatat ke console dan dikembalikan sebagai `500 INTERNAL_ERROR` tanpa membocorkan detail internal.
- Error dari proxy (validasi, allowlist, upstream, timeout, gambar HTML) juga selalu melalui envelope JSON + CORS.

---

## Konfigurasi Environment

| Variable | Wajib | Default | Fungsi |
| --- | --- | --- | --- |
| `BASE_URL_OTAKUDESU` | Tidak | `https://otakudesu.show` | Base URL sumber Otakudesu; host + subdomain otomatis masuk allowlist |
| `BASE_URL_DONGHIVE` | Tidak | `https://donghive.vip` | Base URL sumber Donghive; host + subdomain otomatis masuk allowlist |
| `BASE_URL_OPLOVERZ` | Tidak | `https://oploverz.am` | Base URL sumber Oploverz; host + subdomain otomatis masuk allowlist |
| `ALLOWLIST_HOSTS` | Tidak | lihat `wrangler.jsonc` | Daftar host/pattern tambahan untuk `/proxy`, dipisahkan koma |
| `UPSTREAM_PROXY_URL` | Tidak | - | URL proxy upstream fallback; mendukung `{url}` atau `?url=` |
| `UPSTREAM_PROXY_TOKEN` | Tidak | - | Bearer token untuk proxy upstream (opsional) |
| `RATE_LIMIT_ENABLED` | Tidak | aktif | Isi `false`/`0`/`off` untuk mematikan rate limit |
| `RATE_LIMIT_REQUESTS` | Tidak | `180` | Maks. request JSON API per IP per jendela |
| `RATE_LIMIT_PROXY_REQUESTS` | Tidak | `900` | Maks. request `/proxy` (gambar/video) per IP per jendela |
| `RATE_LIMIT_WINDOW_SECONDS` | Tidak | `60` | Panjang jendela rate limit (maks `3600`) |


Lokasi konfigurasi:

- Production/Cloudflare: `wrangler.jsonc` bagian `vars`.
- Development lokal: salin `.dev.vars.example` menjadi `.dev.vars`, lalu sesuaikan nilainya.
- Jangan commit nilai rahasia ke repository.

Contoh `.dev.vars`:

```dotenv
BASE_URL_OTAKUDESU=https://otakudesu.show
BASE_URL_DONGHIVE=https://donghive.vip
BASE_URL_OPLOVERZ=https://oploverz.am
ALLOWLIST_HOSTS=otakudesu.show,otakudesu.cloud,otakudesu.best,donghive.vip,donghub.vip,www.donghive.vip,oploverz.am,oploverz.xin,*.oploverz.xin,desustream.com,*.desustream.com,desustream.net,*.desustream.net,1.bp.blogspot.com,*.bp.blogspot.com,cdn.odcloud.net,*.odcloud.net,filedon.co,*.filedon.co,googlevideo.com,*.googlevideo.com,upbolt.to,*.upbolt.to,wp.com,*.wp.com,blogger.com,*.blogger.com,acefile.co,*.acefile.co,vik1ngf1le.online,*.vik1ngf1le.online,vikingfile.com,*.vikingfile.com,dailymotion.com,*.dailymotion.com,dmcdn.net,*.dmcdn.net,dm-event.net,*.dm-event.net,mega.nz,*.mega.nz,morencius.com,*.morencius.com,odysee.com,*.odysee.com,odycdn.com,*.odycdn.com,d.tube,*.d.tube,abyssplayer.com,*.abyssplayer.com,abyss.to,*.abyss.to,iamcdn.net,*.iamcdn.net,myvidplay.com,*.myvidplay.com,playmogo.com,*.playmogo.com,doodstream.com,*.doodstream.com,doodcdn.io,*.doodcdn.io,dood.video,*.dood.video,imgds.net,*.imgds.net,sxlzbz.com,*.sxlzbz.com,antsyunboned.com,*.antsyunboned.com,cloudatacdn.com,*.cloudatacdn.com,pixibay.cc,*.pixibay.cc,d2pf0ys5xus6n.cloudfront.net,cdnjs.cloudflare.com,challenges.cloudflare.com,static.cloudflareinsights.com,fonts.googleapis.com,fonts.gstatic.com,www.google.com,www.gstatic.com,chrome.google.com,imasdk.googleapis.com,youtube.googleapis.com,video.google.com,i9.ytimg.com,cdn.jsdelivr.net,unpkg.com,www.googletagmanager.com,mc.yandex.ru,narrow-wilson.s3.eu-west-par.io.cloud.ovh.net
# UPSTREAM_PROXY_URL=https://proxy.example.com/?url=
# UPSTREAM_PROXY_TOKEN=
```

Catatan:
- Jika `BASE_URL_*` diganti ke domain baru, allowlist otomatis memakai domain baru tersebut; entri lama di `ALLOWLIST_HOSTS` tidak ikut terhapus kecuali Anda menghapusnya sendiri.
- URL yang tidak valid di `BASE_URL_*` akan diabaikan dan memakai fallback default.

---

## Menjalankan Lokal

Prasyarat: Node.js (disarankan versi LTS/20+) dan npm.

```bash
npm install

# Salin contoh env lokal
cp .dev.vars.example .dev.vars   # Windows PowerShell: Copy-Item .dev.vars.example .dev.vars

# Jalankan dev server Cloudflare Workers (default http://localhost:8787)
npm run dev
```

Uji cepat lokal:

```bash
curl http://localhost:8787/health
curl http://localhost:8787/api/donghive/home
curl http://localhost:8787/api/oploverz/home
curl "http://localhost:8787/proxy?url=https%3A%2F%2Fdonghive.vip%2Fwp-content%2Fuploads%2F2026%2F12%2FWarriors-Brisk-in-Snow-768x1152.jpg"
```

---

## Testing & Deployment

Script yang tersedia di `package.json`:

| Perintah | Fungsi |
| --- | --- |
| `npm test` | Menjalankan seluruh test di `tests/*.test.ts` (bundling via esbuild lalu `node --test`) |
| `npm run typecheck` | Cek tipe TypeScript (`tsc --noEmit`) |
| `npm run check` | Alias `typecheck` |
| `npm run dry-run` | Simulasi build/deploy Wrangler tanpa upload |
| `npm run dev` | Menjalankan Wrangler dev lokal |
| `npm run deploy` | Deploy ke Cloudflare Workers |

Cakupan test saat ini:

- **Allowlist** (`tests/allowlist.test.ts`): host dinamis dari `BASE_URL_*`, wildcard `*.desustream.com`/`*.desustream.net`, host embed/CDN/redirect baru (Dailymotion, DoodStream, Odysee, DTube, Abyss, Viking, Acefile, subresource embed), penolakan `http:` dan host asing, serta perubahan base URL via env.
- **Cache** (`tests/cache.test.ts`): request bersamaan dengan key sama hanya memanggil loader sekali.
- **Dokumentasi** (`tests/docs.test.ts`): `GET /` mengarahkan browser ke `/docs/`.
- **Parser** (`tests/parsers.test.ts`): normalisasi judul Donghive + `synopsis.paragraphList`, sinopsis & daftar episode Otakudesu, deduplikasi episode/placeholder, pencarian Otakudesu, serta normalisasi URL mirror/server Donghive (wajib https).
- **Oploverz** (`tests/oploverz.test.ts`): parser kartu/home/pagination, jadwal, genre, daftar semua anime, detail + deduplikasi episode, episode + mirror/download, fallback detail slug episode, query search + pagination, allowlist server, dan referer/origin proxy mirror.
- **Proxy** (`tests/proxy.test.ts`): strip `X-Frame-Options` + CSP sandbox, rewrite HTML (`src`/`href`/`poster`, decode `&amp;`), proxy video (`Range`/`If-Range`, `206`, `.m4s`), rewrite `.m3u8` dan manifest DASH `.mpd`, cache gambar (termasuk URL tanpa ekstensi), referer otomatis `desustream.com`/`.net`, pemetaan origin host embed/CDN baru, redirect hop allowlist (termasuk penolakan hop asing), CORS pada error & preflight.
- **Proxy player** (`tests/proxy-player.test.ts`): injeksi CSS stabilizer ke HTML player, tanpa stabilizer untuk HTML biasa, dan video tidak di-retry saat upstream gagal.
- **Rate limit** (`tests/rate-limit.test.ts`): konfigurasi env, pembatasan per bucket, 429 dengan `Retry-After` + header `X-RateLimit-*`.
- **Stream** (`tests/stream.test.ts`): pencarian Otakudesu meneruskan `page` dan mengembalikan `pagination`; `server` Donghive mewajibkan https + allowlist.
- **Transport** (`tests/transport.test.ts`): `503` sementara di-retry, sedangkan `503` ber-challenge menjadi `UPSTREAM_BLOCKED` tanpa retry.

Alur deploy yang disarankan:

```bash
npm test
npm run typecheck
npm run dry-run
npm run deploy
```

> Wrangler akan membaca konfigurasi `wrangler.jsonc` (termasuk `vars`). Pastikan nilai production sudah sesuai sebelum deploy.

---

## Menambah Provider Baru

1. Buat folder `src/providers/<nama>/`.
2. Implementasikan `StreamProvider` dari `src/providers/types.ts`:
   - `id`, `name`, `description`, `aliases`, `actions`
   - `getBaseUrl(env)` (ambil dari env, jangan hardcode domain)
   - `execute(action, context)` yang mengembalikan `{ data, legacy?, meta? }`
3. Gunakan `transportText`/`transportStream` dari `src/core/transport.ts` untuk semua request keluar.
4. Validasi output dengan normalizer/parser di folder provider tersebut.
5. Daftarkan instance provider di `src/providers/registry.ts`.
6. Tambahkan env base URL baru di `src/config/env.ts`, `wrangler.jsonc`, dan `.dev.vars.example` bila diperlukan.

Route dinamis `/api/stream/:provider/:action`, cache, validasi, CORS, dan transport otomatis bekerja tanpa perubahan core.

---

## Struktur Project

```
.
├─ src/
│  ├─ index.ts                  # Entry Hono: CORS global, route, notFound, onError
│  ├─ app-env.ts                # Tipe bindings env Hono
│  ├─ config/
│  │  ├─ env.ts                 # Interface Env, base URL getter, fallback default
│  │  └─ allowlist.ts           # Allowlist dinamis + wildcard + validasi https
│  ├─ core/
│  │  ├─ transport.ts           # Satu-satunya pintu fetch: retry, timeout, fallback proxy
│  │  ├─ cache.ts               # Cache API + memory, TTL per aksi, stale fallback
│  │  ├─ response.ts            # Envelope sukses/error + header CORS
│  │  ├─ errors.ts              # Kelas AppError & kode error
│  │  ├─ html.ts                # Helper parsing HTML (extractParagraphList, dll.)
│  │  ├─ challenge.ts           # Deteksi challenge/blokir upstream
│  │  ├─ cookies.ts             # Utilitas cookie/session
│  │  └─ encoding.ts            # Utilitas base64/URL
│  ├─ routes/
│  │  ├─ health.ts              # /health, /api/health, /api/stream/providers
│  │  ├─ proxy.ts               # /proxy: media/iframe/gambar/m3u8/mpd/HTML + cache
│  │  └─ stream/
│  │     ├─ index.ts            # Route stream dinamis + alias lama
│  │     └─ schemas.ts          # Validasi parameter Zod per aksi
│  └─ providers/
│     ├─ types.ts               # Kontrak StreamProvider
│     ├─ registry.ts            # Registrasi provider aktif
│     ├─ otakudesu/
│     │  ├─ index.ts            # Implementasi provider Otakudesu
│     │  ├─ config.ts           # Konfigurasi & konstanta aksi/nonce
│     │  ├─ session.ts          # Session, nonce, resolve server
│     │  ├─ parsers.ts          # Parsing HTML Otakudesu
│     │  └─ normalizers.ts      # Normalisasi output Otakudesu
│     ├─ donghive/
│     │  ├─ index.ts            # Implementasi provider Donghive
│     │  ├─ config.ts           # Konfigurasi provider
│     │  ├─ session.ts          # Fetch halaman Donghive
│     │  ├─ parsers.ts          # Parsing HTML + normalisasi judul
│     │  └─ normalizers.ts      # Normalisasi output Donghive
│     └─ oploverz/
│        ├─ index.ts            # Implementasi provider Oploverz
│        ├─ config.ts           # Konfigurasi provider
│        ├─ session.ts          # Fetch halaman Oploverz + cookie jar
│        ├─ parsers.ts          # Parsing HTML + mirror/download
│        └─ normalizers.ts      # Normalisasi output Oploverz
├─ scripts/
│  └─ run-smoke-tests.mjs       # Runner test (esbuild + node --test)
├─ tests/
│  ├─ allowlist.test.ts         # Allowlist dinamis, wildcard, validasi https
│  ├─ cache.test.ts             # Coalescing in-flight cache
│  ├─ docs.test.ts              # Redirect / → /docs/
│  ├─ oploverz.test.ts          # Parser & endpoint provider Oploverz
│  ├─ parsers.test.ts           # Parser & normalizer provider
│  ├─ proxy-player.test.ts      # Stabilizer player & retry video
│  ├─ proxy.test.ts             # Proxy media, HTML, m3u8, mpd, gambar, CORS
│  ├─ rate-limit.test.ts        # Rate limit per bucket & header
│  ├─ stream.test.ts            # Endpoint stream (search, server)
│  ├─ transport.test.ts         # Retry & deteksi challenge
│  └─ helpers.ts                # Utilitas bersama test
├─ wrangler.jsonc               # Konfigurasi Worker + vars production
├─ .dev.vars.example            # Contoh environment lokal
├─ package.json
└─ tsconfig.json
```

---

## Batasan & Troubleshooting

### `403 FORBIDDEN_HOST` pada proxy
- **Penyebab**: host target belum ada di allowlist.
- **Solusi**: tambahkan host atau pola `*.host` ke `ALLOWLIST_HOSTS` di `wrangler.jsonc` / `.dev.vars`, lalu deploy ulang (atau restart dev server). Lihat detail host yang diblokir di `error.details.hostname`.

### Poster/player memuat 403 di Console browser
- Biasanya karena HTML player memuat resource dari host CDN tambahan yang belum di-allowlist.
- Cek tab Network untuk URL persisnya, lalu tambahkan host tersebut ke `ALLOWLIST_HOSTS`.

### Video tetap berjalan langsung dari CDN (bukan lewat `/proxy`)
- Rewrite proxy saat ini mencakup HTML `src`/`href`/`poster`, playlist `.m3u8`, dan manifest DASH `.mpd`. URL yang dibentuk dinamis oleh JavaScript inline (mis. `video.src = "https://cdn..."`) tidak ikut di-rewrite.
- Jika CDN tersebut memerlukan proxy/hotlink handling, tambahkan host-nya ke allowlist atau sesuaikan player/frontend untuk memakai `/proxy`.

### `synopsis.paragraphList` kosong
- Cek apakah halaman sumber memang tidak memiliki sinopsis. Jika elemen sinopsis di halaman sumber kosong, API akan mengembalikan array kosong (bukan error).
- Jika halaman sumber berisi sinopsis tetapi hasil tetap kosong, kemungkinan markup sumber berubah; perlu penyesuaian selector di parser/normalizer terkait.

### `UPSTREAM_BLOCKED` / `UPSTREAM_TIMEOUT` / `UPSTREAM_RATE_LIMITED`
- Upstream sedang memblokir, lambat, atau membatasi request.
- API sudah melakukan retry otomatis. Untuk stabilitas tambahan, konfigurasikan `UPSTREAM_PROXY_URL` (+ opsional `UPSTREAM_PROXY_TOKEN`).
- Jika ada cache sebelumnya, API akan mengembalikan data stale (`meta.stale: true`) alih-alih error.
- Khusus mirror/embed yang dilindungi Cloudflare (mis. `upbolt.to`, `myvidplay.com` → `playmogo.com`), sebagian lingkungan (mis. request Node lokal) bisa mendapat challenge saat diproxy; endpoint metadata tetap berjalan, dan fallback `UPSTREAM_PROXY_URL` dapat dipakai bila proxy mirror diperlukan.

### Perubahan markup sumber
- Scraper bergantung pada struktur HTML sumber. Jika sumber mengubah markup, parser/normalizer di folder provider terkait perlu diperbarui.
- Jika hanya domain yang berubah, cukup ubah `BASE_URL_*` di environment.

### Catatan cache
- Cache API Cloudflare bersifat per-colo/edge, sehingga cache bisa berbeda antar lokasi.
- `server` sengaja tidak di-cache karena token/nonce bersifat sementara. `episode` memakai cache internal 90 detik untuk menghemat request upstream, tetapi response-nya `no-store` di browser/CDN karena berisi token server.
- Request bersamaan dengan key sama di-coalesce di memori isolate sehingga hanya satu loader ke upstream yang berjalan.
- Saat ini belum ada endpoint khusus untuk purge cache; cache akan kedaluwarsa sesuai TTL atau jendela stale 24 jam.
