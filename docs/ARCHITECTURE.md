# Arsitektur Pengembang (Adaptation AI Players)

Dokumen ini menjelaskan struktur kode, alur eksekusi tick, pola mixin, dan titik ekstensi di `adaptation_ai_players` agar pengembang lain bisa menambah fitur, memperbaiki bug, atau membuat edisi Beta APIs lokal tanpa merombak sistem inti.

## Peta direktori

```text
scripts/
├── Config.js                 Konstanta global, batas armada, kunci storage, interval loop
├── Main.js                   Entry point dan clock tick global (Main.currentTick)
├── Data/
│   └── EnemyData.js          Konfigurasi perilaku mob musuh
├── Helpers/
│   └── Vectors/V3.js         Operasi vektor 3D ringan
└── LLM/
    ├── LLMTransport.js       Satu-satunya file yang mengimpor @minecraft/server-net
    ├── ChatCommandRouter.js  Parser perintah chat (!) dan scriptevent llm:*
    ├── LLMBridge.js          Konfigurasi API key, failover provider, memori chat, prompt
    ├── RealBotManager.js     Koordinator multi-bot (maks 6) dan facade kompatibilitas
    ├── BotInstance.js        State per bot dan orkestrasi tick AI
    ├── WarManager.js         Sistem 10 fraksi, Duel 1v1, dan Team War
    ├── ConsoleManager.js     AAIP Console Stick dan interaksi jongkok ke tubuh bot
    ├── AutonomousBrain.js    Perencana aktivitas saat bot menganggur
    ├── LivingSMP.js          Obrolan ringan lokal antarbot dan pemain
    ├── QoLManager.js         Attack assist untuk semua bot dan One-Player Sleep
    └── bot/
        ├── BotMixins.js      Daftar terurut 19 mixin perilaku + attachBotMixins()
        ├── BotConstants.js   Daftar blok, ore, makanan, mob, dan helper jarak
        ├── Lang.js           Lokalisasi teks ID dan EN
        ├── BotMenus.js       Semua UI ActionForm dan ModalForm
        ├── FailsafeManager.js Watchdog, TPS governor, circuit breaker, safeTeleport
        ├── SpatialMemory.js  Memori POI, vein ore, grid 32x32, indeks chest
        ├── DynamicItemFinder.js Pencarian item/ore dinamis termasuk blok addon
        ├── InventoryAndCrafting.js Tas, crafting, dan backup 2 slot beserta enchantment
        ├── ChestManager.js   Simpan/ambil chest dan proteksi bangunan
        ├── Navigation.js     Pathing darat, buka/tutup pintu, roaming anti-duplikat
        ├── WaterEscape.js    Keluar dari air dan panjat air terjun
        ├── MiningAndWork.js  Tambang, tebang kayu, tanam ulang, dan furnace
        ├── MilestoneAndHome.js Progres survival otomatis, Zona Aman, dan pulang home
        ├── GroundCombat.js   Melee, shield parry, anti-Creeper, Warden, dan fokus War
        ├── RangedCombat.js   Busur, crossbow, kalkulasi balistik, dan volley udara
        ├── MountCombat.js    Kuda perjalanan, kuda perang, dan Mode Rage
        ├── WaterCombat.js    Trident Riptide, Loyalty, dan pertarungan hujan
        ├── AirCombat.js      Happy Ghast perjalanan dan brake di tepi chunk
        ├── SkyRiderCombat.js Happy Ghast tempur (blue harness) dan 5 combo udara
        ├── NightmareCombat.js Dreadnought Ghast, Wither Phase 2, dan Mace Meteor
        ├── AllyDroneManager.js Mothership Allay drone (Striker dan Kamikaze)
        └── PlayerCompanion.js Loot-keeper kematian player, squad ping, dan HUD Operator
```

## Urutan boot dan alur tick

1. `scripts/Main.js` membuat `globalThis.Main.currentTick` yang naik setiap tick, lalu menunggu 5 tick sebelum memanggil `ConsoleManager.init()` dan `LLMBridge.init()`.
2. `LLMBridge.init()` menyalakan `QoLManager`, `LivingSMP`, `AutonomousBrain`, dan `RealBotManager`, lalu mendaftarkan `scriptEventReceive` lewat `ChatCommandRouter.js`.
3. `RealBotManager.init()` memuat roster bot dari `STORAGE_KEYS.roster`, membuat satu `BotInstance` per entri, lalu menjalankan lima loop terpisah dengan interval dari `scripts/Config.js`:
   - `fastTick` (1 tick / 20Hz): pembaruan aim, penerbangan, dan pemanggilan `inst.tick()` yang digeser per bot memakai `(tickNow + inst.slotIndex * 2) % LOOP_INTERVALS.aiDecisionMod` agar beban CPU beberapa bot tidak menumpuk di tick yang sama.
   - `mediumTick` (2 tick / 10Hz): renang, kavaleri, Trident air, penjaga tebing, serta loop PvP intensitas tinggi saat Duel atau Team War aktif.
   - `creeperHealTick` (3 tick): regenerasi blok ledakan Creeper di Zona Aman.
   - `allyDroneTick` (4 tick / 5Hz): navigasi dan serangan Mothership Ally Drones.
   - `gcTick` (1200 tick / 60 detik): pembersihan cache `failedBlocks`, `failedEntities`, dan deteksi `SimulatedPlayer` duplikat.

## Isolasi state multi-bot

Setiap bot punya `botId` (`bot_1` sampai `bot_6`), `botName`, `teamId`, dan `slotIndex`. Hindari menyimpan state per bot pada variabel statis atau global agar dua bot tidak saling menimpa.

Aturan isolasi yang dipakai di seluruh mixin:
- Gunakan `this.getBotName()` untuk label UI, pesan chat, dan log. Jangan hardcode nama `Ahmad`.
- Gunakan `this.getEntityTag(kind)` dan `this.getOwnerTag()` saat memberi tag ke mount, Ghast, atau Allay agar bot A tidak mengendalikan mount milik bot B.
- Gunakan `this.getInvSaveKey()` dan `this.getHomeSaveKey()` untuk penyimpanan `dynamicProperty`. Slot `bot_1` mempertahankan kunci lama (`ahmad_inv_save`, `ahmad_home`) demi kompatibilitas world lama, sedangkan `bot_2` dan seterusnya memakai `aaip_inv_<botId>` dan `aaip_home_<botId>`.

## Menambah mixin perilaku baru

`BotInstance` menyatukan semua perilaku lewat `scripts/LLM/bot/BotMixins.js`.

1. Buat file baru di `scripts/LLM/bot/NamaFitur.js` yang mengekspor objek berisi method:
   ```js
   export const NamaFitur = {
       initNamaFitur() {
           this.namaFiturCooldown = 0;
       },

       tickNamaFitur(dim, bLoc) {
           if (Main.currentTick < this.namaFiturCooldown) return false;
           this.namaFiturCooldown = Main.currentTick + 40;
           return false;
       }
   };
   ```
2. Impor dan tambahkan `NamaFitur` ke array `BOT_MIXINS` di `scripts/LLM/bot/BotMixins.js`.
3. Panggil `this.initNamaFitur()` di constructor `BotInstance` dan panggil `this.tickNamaFitur(dim, bLoc)` di slot tick yang sesuai (`tick()`, `tickMedium2Hz()`, atau `tickFast20Hz()`).

Pastikan nama method tidak bertabrakan dengan mixin lain. Jalankan skrip audit statis sebelum deploy untuk memeriksa duplikasi method dan panggilan `this.method()` yang belum terdefinisi.

## Menambah perintah chat atau scriptevent

Semua perintah berawalan `!` berada di `tryHandleBangCommand()` dan semua `scriptevent llm:*` berada di `handleScriptEvent()` di `scripts/LLM/ChatCommandRouter.js`. Gunakan helper `requireOperator(player)` untuk perintah yang mengubah konfigurasi world, armada bot, atau status perang.

## Memangkas ke edisi Beta APIs lokal (.mcpack)

Modul `@minecraft/server-net` hanya tersedia di Bedrock Dedicated Server. Karena seluruh pemakaiannya sudah terpusat di `scripts/LLM/LLMTransport.js`, konversi ke addon singleplayer atau LAN dengan Beta APIs hanya membutuhkan dua perubahan:

1. Hapus dependensi `@minecraft/server-net` dari `manifest.json`.
2. Ganti isi `scripts/LLM/LLMTransport.js` menjadi versi offline:
   ```js
   export function isOnlineTransportAvailable() {
       return false;
   }

   export async function requestProviderCompletion() {
       throw new Error("Offline edition: @minecraft/server-net disabled.");
   }
   ```

`LLMBridge.js` otomatis mendeteksi `isOnlineTransportAvailable() === false`, mengosongkan daftar provider online, dan menampilkan label `Offline (Local Edition)` tanpa error runtime.

## Batasan API Bedrock yang wajib dijaga

- Gunakan `simPlayer.disconnect()` untuk menghapus `SimulatedPlayer` di Bedrock 1.26. Jangan hanya mengandalkan `gametest.removeSimulatedPlayer`.
- Di Bedrock 1.26, `entity.applyKnockback({ x, z }, verticalStrength)` memakai objek vektor horizontal sebagai argumen pertama, bukan empat angka terpisah.
- Panggil `dim.getBlock(...)` dan `entity.teleport(...)` di dalam `try/catch` atau lewat `this.safeTeleport(...)` di `FailsafeManager.js` karena chunk yang belum aktif bisa melempar error.
- Selalu bersihkan item di tangan Allay sebelum memanggil `drone.remove()` agar tidak menjatuhkan item tambahan di arena.
