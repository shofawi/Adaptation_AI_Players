# Adaptation AI Players (Beta APIs Edition)

Adaptation AI Players menambahkan sampai enam teman bot `SimulatedPlayer` ke dunia Minecraft Bedrock kamu. Addon ini hanya berupa Behavior Pack tanpa Resource Pack. Bot bisa menambang, bertarung di darat, air, dan udara, menjaga base, mengingat lokasi penting di map, serta ikut duel 1v1 atau perang tim antarfraksi.

Versi ini berjalan lokal tanpa server eksternal dan tanpa API key. Kamu tinggal import `.mcpack`, aktifkan eksperimen Beta APIs, lalu langsung main di singleplayer atau LAN mabar.

## Yang bisa dilakukan bot

### Multi-bot dan kontrol armada
Kamu mulai dengan satu bot bawaan bernama `Ahmad Raja Kegelapan`, lalu bisa menambah sampai 6 bot di dunia yang sama lewat menu `[BOTS]`. Setiap bot punya nama sendiri, tas, armor, enchantment, titik home, dan tim yang tersimpan terpisah.

Lewat menu `[ALL]` atau perintah chat `!all` dan `!tpall`, kamu bisa memindahkan semua bot sekaligus, mengubah mode tempur serentak, atau memerintahkan seluruh tim untuk mengikutimu. Tombol `[TP]` juga punya daftar target, jadi kamu bisa memindahkan satu bot ke posisimu, ke teman mabar lain, atau langsung ke dekat bot lain.

### Empat gaya tempur
Setiap bot bisa diatur ke empat stance di menu `[TEMPUR]`:

- `PEACE`: tidak menyerang duluan. Kalau bertemu Warden, bot jongkok, melempar Snowball ke arah lain, lalu mundur.
- `STEADY`: gaya taktis bawaan. Bot memakai shield parry, serangan kritikal, panah, crossbow, dan taktik Blink Backstab saat menghadapi Warden.
- `AGRESIF`: radar musuh lebih jauh, Mode Rage lebih cepat aktif, dan bot memanggil Sky-Rider Happy Ghast serta 3 Ally Drone (Shadow Wisp) saat pertarungan ramai atau duel.
- `NIGHTMARE`: memanggil Dreadnought Happy Ghast bersama 5 Ally Drone (3 Striker dan 2 Kamikaze) di ruang terbuka. Saat masuk gua sempit atau menyelam, bot otomatis turun ke pola `AGRESIF`.

### Combo udara, air, dan kavaleri
Di udara, bot menunggangi Sky-Rider Happy Ghast (`blue_harness`) dengan lima pola serangan: Sky-Drop Mace Smash, Wind-Lift lalu tembakan Crossbow Multishot, Storm Valkyrie Trident saat hujan, bantuan dorongan Wind Charge saat mengawal player, dan bailout darurat.

Di darat dan air, bot memakai jump crit dengan W-tap, Wind Charge ke Mace Smash, Ender Pearl untuk mendekati mob jarak jauh, serta Riptide dan Loyalty Trident saat menyelam atau hujan. Kalau kamu menunggang kuda, bot ikut memanggil kuda perjalanan yang otomatis berubah menjadi kuda perang begitu kamu memukul mob.

### Perang 10 fraksi dan duel antarbot
Addon ini menyediakan 10 fraksi (`Team 1` sampai `Team 10`) ditambah status `Netral`. Nama tiap fraksi bisa diganti sendiri. Saat mode Duel 1v1 (`!duelbot`) atau Team War (`!startwar`) berjalan, bot berpindah ke loop PvP 10Hz dengan radar 110 meter, arena terlindungi dari kerusakan blok, dan bot baru yang belum punya gear otomatis menerima perlengkapan tempur awal.

### Survival mandiri dan memori dunia
Bot bisa menebang kayu, menanam sapling ulang, menambang ore, memasak di furnace, dan menyetor hasil ke chest sesuai zona yang kamu pilih. Lewat `!cari <item>`, bot bisa mencari blok vanilla maupun ore dari addon lain.

Memori spasial mencatat lokasi penting, vein ore yang masih kaya atau sudah habis, area yang sudah dijelajahi, isi chest, dan titik bahaya. Kamu juga bisa menandai lokasi sendiri lewat `!ingat <nama>` lalu menyuruh bot pergi ke sana dengan `!pergi <nama>`. Saat kamu mati, ketik `!amankan` agar bot berangkat mengambil dan menjaga barang drop kamu.

## Cara pasang

1. Buka file `Adaptation_AI_Players_BetaAPIs_v1.1.0.mcpack` dengan Minecraft Bedrock (`1.26.1` atau lebih baru).
2. Buat dunia baru atau edit dunia yang sudah ada, lalu pasang pack `Adaptation AI Players (Beta APIs)` di tab Behavior Packs.
3. Masuk ke menu Experiments di pengaturan dunia, lalu aktifkan toggle `Beta APIs`.
4. Masuk ke dunia. Operator otomatis menerima AAIP Console Stick. Jongkok lalu klik kanan dengan stick itu (atau ketik `!consoleAAIP` di chat) untuk membuka menu kontrol.

## Perintah chat yang sering dipakai

- `!consoleAAIP`: mengambil ulang AAIP Console Stick.
- `!bots`: melihat daftar bot, HP, stance, dan fraksi.
- `!addbot <nama> [tim]` dan `!rename <nama baru>`: menambah atau mengganti nama bot.
- `!tpall [target]` dan `!all <agresif|nightmare|follow|bodyguard|free|tp>`: mengontrol semua bot sekaligus.
- `!team <nomor>` dan `!team <nama> <nomor>`: mengatur anggota fraksi 1 sampai 10 (`0` untuk Netral).
- `!duelbot <botA> vs <botB>` dan `!startwar [menit]`: memulai duel 1v1 atau perang tim.
- `!cari <item> [jumlah]`: menyuruh bot mencari item atau ore tertentu.
- `!ingat <nama>`, `!pergi <nama>`, dan `!memory`: mengatur lokasi di memori dunia.
- `!hud` dan `!failsafe`: menampilkan HUD status bot di ActionBar atau memeriksa TPS dan cadangan tas.

Kamu juga bisa langsung mengetik perintah santai di chat dengan menyebut nama bot, misalnya `Ahmad ikut aku`, `Ahmad kawal aku`, `Ahmad mining diamond`, atau `Ahmad pulang`.

## Catatan kompatibilitas

- Membutuhkan Minecraft Bedrock `1.26.1` ke atas dengan eksperimen `Beta APIs` aktif (Achievement otomatis nonaktif).
- Tidak bisa dipakai di Minecraft Realms karena Realms tidak mengizinkan `@minecraft/server-gametest`.
- Fitur chat AI online ke Groq atau Gemini hanya ada di edisi Bedrock Dedicated Server karena memakai `@minecraft/server-net`. Di edisi lokal ini, percakapan memakai parser perintah offline.
- Untuk perangkat HP, sebaiknya aktifkan 2 sampai 3 bot saat perang tim agar frame rate tetap nyaman.
