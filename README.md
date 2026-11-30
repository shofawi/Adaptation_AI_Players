# Adaptation AI Players (BDS Edition)

Adaptation AI Players menambahkan sampai enam bot `SimulatedPlayer` ke Minecraft Bedrock Dedicated Server 1.26 ke atas. Paket ini hanya berupa Behavior Pack tanpa Resource Pack. Bot bawaan pertama bernama `Ahmad Raja Kegelapan`, dan Operator bisa menambah, mengganti nama, atau menghapus bot lain langsung dari menu dalam game.

Adaptation AI Players adds up to six standalone `SimulatedPlayer` bots to Minecraft Bedrock Dedicated Server 1.26 and newer. It ships as a single Behavior Pack with no Resource Pack. The default first bot is `Ahmad Raja Kegelapan`, and Operators can create, rename, or remove additional bots from the in-game menu.

Menu, pesan sistem, dan percakapan bot tersedia dalam Bahasa Indonesia dan English. Panduan struktur kode untuk pengembang lain ada di `docs/ARCHITECTURE.md`.

## Panduan Bahasa Indonesia

### Syarat server
- Minecraft Bedrock Dedicated Server `1.26.1` atau lebih baru.
- Modul `@minecraft/server-net` diizinkan di `config/default/permissions.json` bila memakai chat AI online (Groq, Gemini, atau endpoint OpenAI lain).
- Untuk world singleplayer atau LAN dengan toggle Beta APIs tanpa BDS, ganti `scripts/LLM/LLMTransport.js` ke stub offline dan hapus `@minecraft/server-net` dari `manifest.json`. Menu, perintah chat, tempur, dan multi-bot tetap jalan tanpa koneksi internet.

### Cara pasang
1. Salin folder `adaptation_ai_players` ke `worlds/<NamaWorld>/behavior_packs/`.
2. Daftarkan UUID `7f3c9b12-4a8e-4d51-9c2a-6e1b8f0d3a45` (versi `[1, 0, 0]`) ke `worlds/<NamaWorld>/world_behavior_packs.json`.
3. Izinkan `@minecraft/server-net` di `config/default/permissions.json` bila memakai LLM online.
4. Restart server.

Saat restart BDS, tunggu port `19132` keluar dari status `TIME-WAIT` sebelum menjalankan `bedrock_server` lagi, lalu pastikan hanya satu proses server yang aktif.

### Membuka menu Operator
- Setiap Operator menerima AAIP Console Stick saat masuk server.
- Jongkok lalu klik kanan dengan stick itu untuk membuka menu utama.
- Ketik `!consoleAAIP` di chat kalau stick hilang.
- Jongkok lalu klik kanan langsung ke tubuh bot juga membuka menu khusus untuk bot tersebut.

### Multi-bot, fraksi, dan perang tim
Pack ini mendukung sampai 6 bot dalam satu world. Data roster, posisi, tas, armor, enchantment, dan offhand disimpan otomatis per bot ke database world dan dipulihkan saat server menyala lagi.

Menu `[BOTS]` mengatur tambah bot, ganti nama, pilih bot aktif, spawn, dan despawn. Menu `[ALL]` di `[CHAT & Kontrol]` atau `[BOTS]` mengatur semua bot sekaligus (teleport bersama, ubah stance semua bot, ubah mode semua bot, atau spawn dan despawn serentak). Tombol `[TP]` membuka daftar target sehingga bot bisa diteleport ke dirimu sendiri, player manusia lain, atau bot lain.

Sistem tim memakai 10 fraksi (`Team 1` sampai `Team 10`) ditambah status `Netral` (`0`). Setiap fraksi bisa diberi nama sendiri lewat menu `[TIM]` atau `!teamname`. Dalam mode Duel 1v1 (`[DUEL]`) dan Team War (`[WAR]`), bot memakai loop tempur 10Hz, radar musuh 110 meter, perlindungan arena dari perusakan blok, dan perlengkapan tempur awal otomatis bila bot baru belum memiliki gear.

### Bahasa dan API key LLM
Kode sumber tidak menyimpan API key. Semua kredensial disimpan di `dynamicProperty` world.

Lewat menu (khusus Operator):
1. Buka `!consoleAAIP`, pilih `[SISTEM]`, lalu `[LANG] Bahasa` untuk berpindah antara `ID` dan `EN`.
2. Pilih `[AI] Pengaturan LLM & API Key`.
3. Isi Groq API Key, Gemini Key 1, Gemini Key 2, atau endpoint OpenAI custom (OpenRouter, DeepSeek, Ollama, dan sejenisnya).
4. Tekan `[TEST] Tes Koneksi LLM Sekarang`.

Lewat konsol BDS:
```text
scriptevent llm:setkey groq <API_KEY>
scriptevent llm:setkey gemini1 <API_KEY>
scriptevent llm:setkey gemini2 <API_KEY>
scriptevent llm:lang id
scriptevent llm:bots cur
scriptevent llm:failsafe cur
scriptevent llm:status cur
```
Kirim `CLEAR` sebagai nilai untuk menghapus key, misalnya `scriptevent llm:setkey groq CLEAR`.

### Perintah chat cepat
| Perintah | Fungsi |
| :--- | :--- |
| `!consoleAAIP` | Memberikan AAIP Console Stick ke Operator. |
| `!bots` | Menampilkan daftar bot, HP, stance, dan fraksi. |
| `!addbot <nama> [tim]` | Membuat bot baru (maksimal 6 bot). |
| `!rename <nama baru>` | Mengganti nama bot yang sedang dipilih. |
| `!delbot <id atau nama>` | Menghapus bot tambahan (`bot_1` tidak bisa dihapus). |
| `!tpall [target]` | Teleport semua bot online ke dirimu atau target tertentu. |
| `!all <aksi>` | Mengatur stance, mode, `tp`, `spawn`, atau `despawn` untuk semua bot. |
| `!teams` | Melihat anggota setiap fraksi. |
| `!team <nomor>` / `!team <nama> <nomor>` | Memasukkan dirimu, player lain, atau bot ke fraksi `0` sampai `10`. |
| `!teamname <1-10> <nama>` | Mengganti nama fraksi. |
| `!duelbot <botA> vs <botB>` | Memulai duel 1v1 antarbot (`!stopduelbot` untuk berhenti). |
| `!startwar [menit]` | Memulai perang antarfraksi (`!stopwar` untuk berhenti). |
| `!cari <item> [jumlah]` | Mencari item atau ore secara dinamis, termasuk blok addon. |
| `!ingat <nama>` / `!lupa <nama>` / `!pergi <nama>` | Menyimpan, menghapus, atau mendatangi titik lokasi di memori dunia. |
| `!memory` | Melihat ringkasan memori spasial (POI, chest, vein, bahaya). |
| `!amankan` | Mengirim bot untuk mengambil dan menjaga barang drop saat kamu mati. |
| `!hud` | Menghidupkan atau mematikan ActionBar status bot untuk Operator. |
| `!failsafe` | Menampilkan TPS, status circuit breaker, dan cadangan tas. |

Menyebut nama bot di chat biasa (contoh: `Ahmad pulang`, `Kar Kopling ikut aku`, `Ahmad mining diamond`) langsung mengirim perintah ke bot tersebut.

### Empat mode tempur (`[TEMPUR]`)
| Mode | Perilaku |
| :--- | :--- |
| `PEACE` | Tidak menyerang duluan. Saat bertemu Warden, bot jongkok, melempar Snowball pengecoh, lalu menjauh. |
| `STEADY` | Mode taktis bawaan. Melawan Warden dengan Blink Backstab lalu kembali menembak dari jarak aman. |
| `AGRESIF` | Radar luas, Mode Rage aktif, Sky-Rider Happy Ghast dan 3 Ally Drone (Shadow Wisp) ikut membantu saat pertempuran ramai atau saat Duel/War. |
| `NIGHTMARE` | Happy Ghast Dreadnought dan 5 Ally Drone (3 Striker, 2 Kamikaze) di ruang terbuka. Di gua sempit atau dalam air, bot turun ke skill `AGRESIF`. |

### Sistem tempur dan survival
Darat dan kavaleri:
- Jump crit dengan W-tap, Shield Parry dengan serangan balik kapak untuk Ravager atau Vindicator, Wind Charge ke Mace Smash, dan Ender Pearl untuk mendekati musuh jarak jauh.
- Kuda perjalanan ikut muncul saat kamu menunggang kuda dan otomatis berubah menjadi kuda perang saat kamu memukul mob.
- Dalam mode pengawal (`bodyguard`), bot memakai Wind Charge untuk menjauhkan musuh dari kamu dan melempar Splash Healing II.

Udara dan drone sekutu:
- Sky-Rider Happy Ghast (`minecraft:blue_harness`) memakai lima pola combo: Sky-Drop Mace Smash, Wind-Lift dengan Crossbow Multishot, Storm Valkyrie Trident, Bodyguard Gunship Peel, dan Tactical Bailout.
- Mothership Ally Drones memakai entitas Allay yang dipersenjatai item non-drop (`echo_shard`, `blaze_rod`, `fire_charge`) dan otomatis dibersihkan sebelum despawn. Jika tidak ada target selama 9 detik, drone mundur sendiri dengan cooldown gelombang 22 detik.

Air, hujan, dan jarak jauh:
- Riptide Sky-Launch ke Mace Smash, Riptide Pinball Chain, Depth-Dive terhadap Guardian atau Drowned, serta Trident Loyalty dan Channeling saat hujan.
- Crossbow Multishot Quick Charge III dipakai pada 6 sampai 10 meter, Piercing IV pada 10,5 sampai 24 meter, dan Firework 7 bintang dari tempat tinggi.

Survival, memori spasial, dan failsafe:
- Memori spasial menyimpan POI, vein ore (kaya atau habis), grid eksplorasi 32x32, indeks isi chest, pintu masuk gua, dan catatan bahaya dengan peluruhan otomatis setelah 3 hari Minecraft.
- Pencari item dinamis membaca `BlockTypes.getAll()` untuk mengenali ore vanilla maupun addon saat kamu memakai `!cari`.
- Failsafe menjaga server lewat `watchdogTerminate`, TPS governor (menurunkan beban otomatis saat TPS turun), lease timer untuk flag aktif yang macet, circuit breaker per subsistem, penjaga void dan atap Nether, serta cadangan tas 2 slot lengkap dengan enchantment.

---

## English User Guide

### Server requirements
- Minecraft Bedrock Dedicated Server `1.26.1` or newer.
- Allow `@minecraft/server-net` in `config/default/permissions.json` when using online LLM chat (Groq, Gemini, or any OpenAI-compatible endpoint).
- For local singleplayer or LAN worlds with Beta APIs enabled, swap `scripts/LLM/LLMTransport.js` to an offline stub and remove `@minecraft/server-net` from `manifest.json`. Menus, chat commands, combat, and multi-bot management continue working offline.

### Installation
1. Copy `adaptation_ai_players` into `worlds/<WorldName>/behavior_packs/`.
2. Register UUID `7f3c9b12-4a8e-4d51-9c2a-6e1b8f0d3a45` (version `[1, 0, 0]`) in `worlds/<WorldName>/world_behavior_packs.json`.
3. Allow `@minecraft/server-net` in `config/default/permissions.json` if you use online LLM chat.
4. Restart the server.

Wait until port `19132` clears `TIME-WAIT` before starting `bedrock_server` again, and confirm only one server process is running.

### Core capabilities
- Up to 6 persistent `SimulatedPlayer` bots per world with independent inventory, enchantment backup, home, and team assignment.
- Operator Console Stick (`!consoleAAIP`, sneak + right click) with target-picker teleport (`[TP]`), fleet-wide controls (`[ALL]`), bot roster manager (`[BOTS]`), and LLM key configuration (`[AI]`).
- 10 customizable factions (`Team 1` to `Team 10` plus `Neutral`), 1v1 bot duels (`!duelbot`), and multi-faction Team War (`!startwar`) running a 10Hz combat loop with 110m target radar and automatic starter war kits.
- Four combat stances (`PEACE`, `STEADY`, `AGRESIF`, `NIGHTMARE`) combining ground melee, cavalry, water trident tactics, Sky-Rider Happy Ghast combos, and Mothership Allay drones.
- Persistent spatial world memory (`!ingat`, `!pergi`, `!memory`), dynamic vanilla and addon item finder (`!cari`), death loot-keeper (`!amankan`), Operator HUD (`!hud`), and runtime failsafes (watchdog guard, TPS governor, circuit breakers, and two-slot enchanted inventory backups).

### Known limits
- `SimulatedPlayer` requires BDS or a local world with Beta APIs enabled. Minecraft Realms does not allow `@minecraft/server-gametest`.
- On mobile devices hosting local worlds, running more than 2 or 3 bots at once during Team War or `NIGHTMARE` can reduce client frame rate.
- Developer architecture, mixin wiring, and instructions for building the offline Beta APIs `.mcpack` live in `docs/ARCHITECTURE.md`.
