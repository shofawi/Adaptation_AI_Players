# Adaptation AI Players

![Minecraft Bedrock](https://img.shields.io/badge/Minecraft_Bedrock-1.26.1+-green)
![Edition](https://img.shields.io/badge/Edition-Beta_APIs_Local-blue)
![Multi-Bot](https://img.shields.io/badge/Multi--Bot-Up_to_6-purple)
![License](https://img.shields.io/badge/License-GPLv3-orange)

Adaptation AI Players adalah addon (Behavior Pack dan Resource Pack UI ringan) untuk Minecraft Bedrock 1.26.1 ke atas yang menambahkan sampai enam bot `SimulatedPlayer` ke dunia lokal atau LAN. Bot dapat bermain survival mandiri, membantu menebang kayu dan menambang saat mengikutimu, menampilkan isi tas dalam tampilan grid 9x6 seperti inventory biasa, bertarung di darat, air, dan udara, menyimpan memori lokasi dunia, serta ikut duel 1v1 maupun perang 10 fraksi.

Edisi di repositori ini berjalan sepenuhnya offline tanpa `@minecraft/server-net` dan tanpa API key. Untuk dokumentasi teknis dan cara mengembangkan modul baru, lihat [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Ringkasan fitur

### Grid inventory bot 9x6 dan UI gelap
Setiap bot punya tampilan inventory grid 9x6 seperti peti dan inventory player biasa, lengkap dengan tema gelap obsidian-ungu untuk seluruh menu Console. Item Operator Console kini memakai item custom `aaip:console_device` sehingga tidak pernah ikut terpakai saat crafting.

Buka tas bot lewat tombol `Tas Bot (Grid 9x6)` di Console atau ketik `!inv` (`!tas`) di chat:
- Baris atas menampilkan slot Helmet, Chestplate, Leggings, Boots, Offhand, tombol kirim item dari tanganmu, drop loot, dan kembali ke menu.
- Baris tengah dan bawah menampilkan 27 slot tas utama serta 9 slot hotbar lengkap dengan ikon item, angka stack, durability, dan daftar enchantment.
- Klik slot mana saja untuk mengambil semua atau separuh item ke tasmu, menukar dengan item di tanganmu, memasukkan item ke slot kosong, memaksa bot memegang slot hotbar, atau menjatuhkan item ke tanah.

### Zona aman tersinkron dan terbang 1 klik
Semua Zona Aman rumah tersinkron otomatis ke seluruh bot di dunia (termasuk bot baru yang baru kamu buat). Di menu `Zona & Terbang`, daftar lokasi tersimpan langsung tampil di bagian atas. Klik salah satu zona untuk langsung terbang bersama memakai Happy Ghast (bot otomatis menjemputmu dulu jika posisinya sedang jauh, tanpa perlu TP manual), mengirim semua bot terbang bersama, atau memindahkan seluruh armada ke zona itu.

### Armada multi-bot dan kontrol terpusat
Dunia dimulai dengan satu bot bawaan bernama `Ahmad Raja Kegelapan`. Operator dapat menambah sampai 6 bot, mengganti nama, memilih bot aktif, serta mengatur seluruh armada sekaligus lewat menu `[BOTS]` dan `[ALL]`. Setiap bot menyimpan posisi, tas, armor, enchantment, offhand, titik home, dan fraksinya secara terpisah di database world.

Tombol `[TP]` memiliki pemilih target sehingga satu bot bisa dipindahkan ke posisimu, ke teman mabar lain, atau langsung ke dekat bot lain. Perintah `!all` dan `!tpall` mengatur semua bot sekaligus dalam satu langkah.

### Co-op saat follow dan bodyguard
Dalam mode `follow` atau `bodyguard`, bot mendeteksi aktivitasmu lewat `playerBreakBlock`. Saat kamu menebang pohon, menambang ore, memanen tanaman, atau menggali di luar Zona Aman, bot ikut membantu pekerjaan di sekitarmu sambil tetap menjaga jarak dan langsung beralih ke pertarungan jika mob mendekat. Di mode `follow`, memegang kapak di dekat pohon atau pickaxe di dekat ore terbuka juga memicu bantuan otomatis.

### Otak survival mandiri dan SMP hidup (offline)
Di mode `free`, `AutonomousBrain` mengevaluasi kondisi tiap bot secara berkala tanpa membutuhkan internet: pulang setor chest saat tas hampir penuh, berburu saat makanan menipis, menambang bertahap dari kayu sampai diamond, memasak di furnace, dan berjaga di base pada malam hari. `LivingSMP` memberi reaksi lokal saat pemain mati, pengingat saat malam tiba, dan obrolan singkat antarbot saat dua bot atau lebih berada di dekatmu.

### Empat gaya tempur (`[TEMPUR]`)
| Mode | Perilaku |
| :--- | :--- |
| `PEACE` | Tidak menyerang duluan. Saat bertemu Warden, bot jongkok, melempar Snowball pengecoh, lalu mundur. |
| `STEADY` | Mode taktis bawaan. Memakai shield parry, jump crit, panah, crossbow, dan Blink Backstab terhadap Warden. |
| `AGRESIF` | Radar lebih luas, Mode Rage aktif, serta memanggil Sky-Rider Happy Ghast (`blue_harness`) dan 3 Ally Drone (Shadow Wisp). |
| `NIGHTMARE` | Memanggil Dreadnought Happy Ghast dan 5 Ally Drone (3 Striker, 2 Kamikaze) di ruang terbuka. Di gua sempit atau dalam air, bot memakai pola `AGRESIF`. |

Combo tempur mencakup Sky-Drop Mace Smash, Wind-Lift dengan Crossbow Multishot, Storm Valkyrie Trident saat hujan, Riptide Pinball di air, kuda perjalanan yang berubah menjadi kuda perang saat kamu memukul mob, dan Rescue Peel saat mengawal pemain.

### Perang 10 fraksi dan duel antarbot
Tersedia 10 fraksi (`Team 1` sampai `Team 10`) ditambah status `Netral` (`0`), masing-masing bisa diberi nama sendiri lewat menu `[TIM]` atau `!teamname`. Saat Duel 1v1 (`!duelbot`) atau Team War (`!startwar`) berjalan, bot memakai loop PvP 10Hz dengan radar musuh 110 meter, perisai arena anti-pecah blok, dan perlengkapan tempur awal otomatis bagi bot baru yang belum punya gear.

### Memori spasial, pencari item dinamis, dan failsafe
Memori dunia (`!ingat`, `!pergi`, `!lupa`, `!memory`) mencatat POI buatan pemain, vein ore kaya atau habis, area eksplorasi grid 32x32, indeks isi chest, pintu masuk gua, dan titik bahaya. Perintah `!cari <item> [jumlah]` mengenali ore vanilla maupun blok dari addon lain lewat `BlockTypes.getAll()`.

`FailsafeManager` melindungi world lewat pembatalan `watchdogTerminate`, TPS governor yang menurunkan beban saat tick melambat, circuit breaker per subsistem, penjaga void dan atap Nether, serta cadangan tas 2 slot lengkap dengan enchantment.

## Cara pasang

### Memakai file `.mcaddon` (disarankan untuk pemain)
1. Unduh file `Adaptation_AI_Players_BetaAPIs_v1.2.2.mcaddon` dari halaman [Releases](https://github.com/shofawi/Adaptation_AI_Players/releases) atau dari repositori ini.
2. Buka file tersebut dengan Minecraft Bedrock (`1.26.1` atau lebih baru). Behavior Pack dan Resource Pack UI otomatis terpasang sekaligus.
3. Pasang Behavior Pack `Adaptation AI Players (Beta APIs)` di pengaturan dunia (Resource Pack UI otomatis ikut aktif).
4. Buka tab Experiments pada pengaturan dunia, lalu aktifkan `Beta APIs`.
5. Masuk ke dunia. Operator otomatis menerima AAIP Console Stick (jongkok + klik kanan untuk membuka menu, atau ketik `!consoleAAIP` di chat).

### Memasang dari source (untuk pengembang)
1. Clone repositori ini ke folder `development_behavior_packs/` (PC/Android) atau `worlds/<NamaWorld>/behavior_packs/` (BDS).
2. Jika ingin mengaktifkan chat LLM online (Groq, Gemini, OpenRouter) di Bedrock Dedicated Server, ganti `scripts/LLM/LLMTransport.js` ke adapter `@minecraft/server-net` dan tambahkan dependensi tersebut di `manifest.json` serta `config/default/permissions.json`. Panduan lengkap ada di [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Daftar perintah chat

| Perintah | Fungsi |
| :--- | :--- |
| `!consoleAAIP` | Mengambil ulang AAIP Console Stick (khusus Operator). |
| `!inv [nama]` / `!tas [nama]` | Membuka tampilan grid 9x6 inventory bot (armor, offhand, tas, hotbar). |
| `!bots` | Melihat daftar bot, HP, stance, dan fraksi. |
| `!addbot <nama> [tim]` | Menambah bot baru (maksimal 6 bot). |
| `!rename <nama baru>` | Mengganti nama bot yang sedang dipilih. |
| `!delbot <id atau nama>` | Menghapus bot tambahan (`bot_1` bersifat permanen). |
| `!tpall [target]` | Memindahkan semua bot online ke dirimu atau target tertentu. |
| `!all <aksi>` | Mengatur stance, mode, `tp`, `spawn`, atau `despawn` untuk semua bot. |
| `!teams` | Menampilkan anggota tiap fraksi. |
| `!team <nomor>` / `!team <nama> <nomor>` | Memasukkan dirimu, pemain lain, atau bot ke fraksi `0` sampai `10`. |
| `!teamname <1-10> <nama>` | Mengganti nama fraksi. |
| `!duelbot <botA> vs <botB>` | Memulai duel 1v1 antarbot (`!stopduelbot` untuk berhenti). |
| `!startwar [menit]` | Memulai perang antarfraksi (`!stopwar` untuk berhenti). |
| `!cari <item> [jumlah]` | Mencari item atau ore secara dinamis. |
| `!ingat <nama>` / `!lupa <nama>` / `!pergi <nama>` | Menyimpan, menghapus, atau mendatangi titik di memori dunia. |
| `!memory` | Melihat ringkasan memori spasial. |
| `!amankan` | Mengirim bot untuk mengambil dan menjaga barang drop saat kamu mati. |
| `!hud` | Menghidupkan atau mematikan ActionBar status bot. |
| `!failsafe` | Menampilkan TPS, circuit breaker, dan status cadangan tas. |

Kamu juga bisa memberi instruksi langsung lewat chat biasa dengan menyebut nama bot atau `semua`, misalnya `Ahmad ikut aku`, `Ahmad kawal aku`, `Ahmad mining diamond`, `Ahmad mode agresif`, atau `semua pulang`.

## Struktur kode singkat

- `scripts/Config.js`: batas armada, kunci storage `dynamicProperty`, dan interval tick.
- `scripts/Main.js`: bootstrap dan clock tick global.
- `scripts/LLM/RealBotManager.js`: koordinator armada multi-bot dan event dunia (`playerBreakBlock`, `explosion`, `entityDie`).
- `scripts/LLM/BotInstance.js`: state per bot, loop AI, dan Co-Op Smart Assist.
- `scripts/LLM/LLMTransport.js`: adapter transport terisolasi (versi offline + parser perintah chat lokal).
- `scripts/LLM/ChatCommandRouter.js`: router perintah `!` dan `scriptevent`.
- `scripts/LLM/WarManager.js`: sistem 10 fraksi, Duel 1v1, dan Team War 10Hz.
- `scripts/LLM/bot/BotMixins.js`: daftar terurut 19 modul perilaku bot.

## Batasan yang perlu diketahui

- Memerlukan Minecraft Bedrock `1.26.1` ke atas dengan eksperimen `Beta APIs` aktif (Achievement otomatis nonaktif).
- Tidak berjalan di Minecraft Realms karena Realms tidak mengizinkan `@minecraft/server-gametest`.
- Pada perangkat HP, sebaiknya aktifkan 2 sampai 3 bot saat Team War atau mode `NIGHTMARE` agar frame rate tetap stabil.

## English summary

Adaptation AI Players is a standalone Behavior Pack (no Resource Pack) for Minecraft Bedrock `1.26.1+` with Beta APIs enabled. It adds up to 6 persistent `SimulatedPlayer` bots with independent inventories, Co-Op mining and logging assist during `follow` and `bodyguard`, an offline autonomous survival brain, four combat stances (`PEACE`, `STEADY`, `AGRESIF`, `NIGHTMARE`), Sky-Rider Happy Ghast combos, Mothership Allay drones, 10 customizable factions with 10Hz Team War and 1v1 Bot Duels, persistent spatial world memory, a dynamic item finder, and runtime failsafes.

Install `Adaptation_AI_Players_BetaAPIs_v1.1.0.mcpack`, enable `Beta APIs` in world experiments, and use `!consoleAAIP` (or sneak + right click with the Operator Console Stick) to open the control menu. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module layout and mixin guide.

## Kontribusi dan lisensi

Pull Request, laporan bug, dan ide fitur baru terbuka lewat menu Issues dan Pull Requests di repositori ini. Pastikan perubahan pada `scripts/` lolos pemeriksaan ESM (`node --input-type=module --check`) sebelum dikirim.

Proyek ini dirilis di bawah lisensi [GNU General Public License v3.0](LICENSE). Kamu bebas memakai, mempelajari, dan memodifikasi kodenya selama perubahan yang didistribusikan ulang tetap menyertakan kredit dan memakai lisensi GPLv3 yang sama.
