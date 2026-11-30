import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";

import { getLang, tr } from "LLM/bot/Lang";
import ConsoleManager from "LLM/ConsoleManager";
import { isOnlineTransportAvailable } from "LLM/LLMTransport";
import WarManager from "LLM/WarManager";

const AAIP_MENU_FLAG = "§a§a§i§p§m§n§r";

function createAAIPMenu(titleText) {
    return new ActionFormData().title(AAIP_MENU_FLAG + titleText);
}

const STANCE_LABELS = {
    peace: "§aPEACE",
    steady: "§bSTEADY",
    agresif: "§eAGRESIF",
    nightmare: "§cNIGHTMARE"
};

// Operator UI menus for Adaptation AI Players (supports Indonesian and English).
export const BotMenus = {
    openQuickMenu(player) {
        if (!player?.isValid) return;
        const online = this.isOnline();
        const form = createAAIPMenu("AAIP - " + this.getBotName());
        if (!online) {
            form.body(
                tr(
                    "§fStatus: §cOFFLINE\n§7Bot SimulatedPlayer mandiri (chunk & mob farm aktif).\n§7Ketik §e!consoleAAIP §7kapan saja jika stick konsol hilang.",
                    "§fStatus: §cOFFLINE\n§7Standalone SimulatedPlayer bot (keeps chunks and mob farms active).\n§7Type §e!consoleAAIP §7anytime if you lose the console stick."
                )
            );
            form.button(tr("§a[+] §fSpawn " + this.getBotName() + " di Sini", "§a[+] §fSpawn " + this.getBotName() + " Here"));
            form.button(tr("§b[AI] §fPengaturan LLM & API Key", "§b[AI] §fLLM & API Key Settings"));
            form.button("§d[LANG] §f" + tr("Bahasa: ", "Language: ") + (getLang() === "en" ? "§aEnglish (EN)" : "§aIndonesia (ID)"));
            form.button(tr("§e[STICK] §fAmbil AAIP Console Stick", "§e[STICK] §fGet AAIP Console Stick"));
            form.show(player).then((res) => {
                if (res.canceled || res.selection === undefined) return;
                if (res.selection === 0) this.spawnAtPlayer(player);
                else if (res.selection === 1) this.openLLMConfigMenu(player);
                else if (res.selection === 2) {
                    this.setBotLanguage(getLang() === "en" ? "id" : "en", player);
                    this.openQuickMenu(player);
                } else if (res.selection === 3) ConsoleManager.giveConsoleStick(player, true);
            }).catch(() => {});
            return;
        }

        const hp = Math.round(this.bot.getComponent("minecraft:health")?.currentValue ?? 20);
        const loc = this.bot.location;
        const stanceKey = this.combatStance || "steady";
        const stanceLbl = STANCE_LABELS[stanceKey] || "§bSTEADY";
        const teamBadge = WarManager.getTeamBadge(WarManager.getBotTeam(this.botId));
        const fleetOnline = this.fleet?.getOnlineBots?.().length ?? 1;
        const fleetTotal = this.fleet?.getAllBots?.().length ?? 1;

        form.body(
            "§fStatus: §aONLINE §7| §fHP: §a" + hp + "/20 §7| §fMode: " + stanceLbl + "\n" +
            "§fFraksi: " + teamBadge + " §7| §fArmada: §d" + fleetOnline + "/" + fleetTotal + " Bot\n" +
            tr("§fTugas: §b", "§fTask: §b") + this.mode + " §7| §fPos: §7X:" + Math.floor(loc.x) + " Y:" + Math.floor(loc.y) + " Z:" + Math.floor(loc.z) + "\n" +
            "§fAir: " + (this.elytraCombatEnabled ? "§aON" : "§7OFF") +
            " §7| §fMount: " + (this.adaptiveCombatEnabled ? "§aON" : "§7OFF") +
            " §7| §fBoss: " + (this.wardenEmergencyFlight ? "§aON" : "§7OFF") +
            " §7| §fWater: " + (this.aquaticCombatEnabled ? "§aON" : "§7OFF") + "\n" +
            (this.terminatorTargetPlayerName ? (tr("§cTarget Kunci: §e", "§cLocked Target: §e") + this.terminatorTargetPlayerName + "\n") : "") +
            "§7LLM: §b" + this.bridge.getActiveProviderLabel()
        );

        form.button(tr("§b[CHAT] §fChat AI & Kontrol Cepat", "§b[CHAT] §fAI Chat & Quick Controls"), "textures/items/book_writable");
        form.button(tr("§6[TAS] §fLihat Inventory Bot (Grid 9x6)", "§6[INV] §fView Bot Inventory (9x6 Grid)"), "textures/blocks/chest_front");
        form.button(tr("§e[TEMPUR] §fMode Tempur (" + stanceKey.toUpperCase() + ") & Gear", "§e[COMBAT] §fCombat Mode (" + stanceKey.toUpperCase() + ") & Gear"), "textures/items/diamond_sword");
        form.button(tr("§d[BOTS] §fMulti-Bot (" + fleetOnline + "/" + fleetTotal + ") & Rename", "§d[BOTS] §fMulti-Bot (" + fleetOnline + "/" + fleetTotal + ") & Rename"), "textures/items/name_tag");
        form.button(tr("§4[WAR] §fFraksi (Team 1-10), Duel Bot & War", "§4[WAR] §fFactions (Team 1-10), Bot Duel & War"), "textures/items/crossbow_standby");
        form.button(tr("§a[TUGAS] §fBodyguard, Mining, Logging & Hunt", "§a[TASKS] §fBodyguard, Mining, Logging & Hunt"), "textures/items/diamond_pickaxe");
        form.button(tr("§6[AUTO] §fMilestone Rekursif & Siklus Chest", "§6[AUTO] §fAuto Milestone & Chest Loops"), "textures/blocks/crafting_table_top");
        form.button(tr("§a[ZONA] §fZona Aman Rumah (" + this.safeZones.length + " Zona)", "§a[ZONE] §fSafe Zones (" + this.safeZones.length + " Zones)"), "textures/items/compass_item");
        form.button(tr("§7[SISTEM] §fBahasa, HUD, AI Lokal, Verbose & Console", "§7[SYSTEM] §fLanguage, HUD, Local AI, Verbose & Console"), "textures/items/redstone_dust");

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.openChatControlMenu(player); break;
                case 1: this.openBotInventoryGrid(player); break;
                case 2: this.openCombatMenu(player); break;
                case 3: this.openMultiBotMenu(player); break;
                case 4: this.openFactionWarMenu(player); break;
                case 5: this.openTasksMenu(player); break;
                case 6: this.openAutoMenu(player); break;
                case 7: this.openSafeZoneMenu(player); break;
                case 8: this.openSystemMenu(player); break;
            }
        }).catch(() => {});
    },

    openChatControlMenu(player) {
        if (!player?.isValid) return;
        const bName = this.getBotName();
        const form = createAAIPMenu("AAIP - " + bName)
            .body(tr("§fKontrol cepat untuk §e", "§fQuick controls for §e") + bName + "\n" + tr("§7Tas: ", "§7Bag: ") + this.getInventorySummary())
            .button(tr("§b[CHAT] §fChat dengan " + bName + " (§7", "§b[CHAT] §fChat with " + bName + " (§7") + this.bridge.getActiveProviderLabel() + "§f)", "textures/items/book_writable")
            .button(tr("§a[TP] §fTeleport " + bName + " (Pilih Target Player/Bot)", "§a[TP] §fTeleport " + bName + " (Pick Player/Bot)"), "textures/items/ender_pearl")
            .button(tr("§a[TP ALL] §fTeleport SEMUA Bot ke Target", "§a[TP ALL] §fTeleport ALL Bots to Target"), "textures/items/ender_eye")
            .button(tr("§d[ALL] §fKontrol SEMUA Bot Sekaligus", "§d[ALL] §fControl ALL Bots at Once"), "textures/items/aaip_console_device")
            .button(tr("§d[FIX] §fRefresh Visual " + bName + " (Anti Ghoib)", "§d[FIX] §fRefresh " + bName + " Visual (Fix Invisible)"), "textures/items/clock")
            .button(tr("§e[LOOT] §fAmbil Hasil Kerja " + bName, "§e[LOOT] §fCollect " + bName + " Loot"), "textures/blocks/chest_front")
            .button(tr("§c[OFF] §fDespawn " + bName, "§c[OFF] §fDespawn " + bName), "textures/ui/cancel")
            .button(tr("§7[<] §fKembali ke Menu Utama", "§7[<] §fBack to Main Menu"), "textures/items/arrow");

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.bridge.openChatForm(player, this.botId); break;
                case 1: this.openTeleportTargetMenu(player, false); break;
                case 2: this.openTeleportTargetMenu(player, true); break;
                case 3: this.openControlAllBotsMenu(player); break;
                case 4: this.refreshBotVisualInPlace(null, null, player, "menu_fix"); break;
                case 5: this.dropLoot(player, "all"); break;
                case 6: this.despawn(player); break;
                case 7: this.openQuickMenu(player); break;
            }
        }).catch(() => {});
    },

    openTeleportTargetMenu(player, teleportAll = false) {
        if (!player?.isValid) return;
        const targets = [];
        // 1. Dirimu sendiri selalu paling atas
        targets.push({ entity: player, label: "§a[AKU] §f" + player.name + " (Posismu Sekarang)" });
        // 2. Semua player manusia lain yang online
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || p.id === player.id) continue;
                if (this.fleet?.isBotEntity?.(p)) continue;
                targets.push({ entity: p, label: "§b[PLAYER] §f" + p.name });
            }
        } catch {}
        // 3. Semua bot online lain (enak untuk mempertemukan 2 bot untuk Duel/War!)
        for (const inst of (this.fleet?.getOnlineBots?.() || [])) {
            if (!teleportAll && inst.botId === this.botId) continue;
            targets.push({
                entity: inst.bot,
                label: "§d[BOT] §f" + inst.getBotName() + " " + WarManager.getTeamBadge(WarManager.getBotTeam(inst.botId))
            });
        }

        const form = createAAIPMenu(teleportAll ? "TP SEMUA Bot → Pilih Target" : ("TP " + this.getBotName() + " → Pilih Target"))
            .body(
                teleportAll
                    ? "§fPilih player atau bot tujuan untuk memindahkan §eSEMUA bot online§f:"
                    : ("§fPilih player atau bot tujuan untuk memindahkan §d" + this.getBotName() + "§f:")
            );
        for (const t of targets) form.button(t.label);
        form.button("§7[<] §fKembali");

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection >= targets.length) {
                this.openChatControlMenu(player);
                return;
            }
            const chosen = targets[res.selection];
            if (!chosen?.entity?.isValid) return;
            if (teleportAll) {
                this.fleet?.teleportAllBotsTo?.(chosen.entity, player);
            } else {
                this.teleportToPlayer(chosen.entity);
                player.sendMessage("§a[TP] §d" + this.getBotName() + " §fberhasil di-TP ke dekat §e" + (chosen.entity.name || "target") + "§f!");
            }
        }).catch(() => {});
    },

    openControlAllBotsMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const onCnt = this.fleet.getOnlineBots().length;
        const totCnt = this.fleet.getAllBots().length;
        const form = createAAIPMenu("Kontrol SEMUA Bot (" + onCnt + "/" + totCnt + ")")
            .body("§fAksi massal untuk seluruh armada bot sekaligus:")
            .button("§a[TP ALL] §fTeleport Semua Bot ke Player/Bot Pilihan")
            .button("§e[STANCE ALL] §fUbah Mode Tempur Semua Bot")
            .button("§b[FOLLOW ALL] §fSemua Bot Ikut Aku (Follow)")
            .button("§6[GUARD ALL] §fSemua Bot Kawal Aku (Bodyguard)")
            .button("§2[FREE ALL] §fSemua Bot Survival Bebas (Free)")
            .button("§7[AFK ALL] §fSemua Bot Diam di Tempat (AFK)")
            .button("§d[HOME ALL] §fSemua Bot Pulang ke Base")
            .button("§a[SPAWN ALL] §fSpawn Semua Bot yang Offline")
            .button("§c[DESPAWN ALL] §fDespawn Semua Bot")
            .button("§7[<] §fKembali");

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.openTeleportTargetMenu(player, true); break;
                case 1: this.openAllStancePickerMenu(player); break;
                case 2: this.fleet.setAllBotsMode("follow", player, 360, "all"); break;
                case 3: this.fleet.setAllBotsMode("bodyguard", player, 0, "all"); break;
                case 4: this.fleet.setAllBotsMode("free", player, 0, "all"); break;
                case 5: this.fleet.setAllBotsMode("afk", player, 0, "all"); break;
                case 6: this.fleet.setAllBotsMode("go_home", player, 240, "all"); break;
                case 7: this.fleet.spawnAllOfflineBotsAt(player, player); break;
                case 8: this.fleet.despawnAllBots(player); break;
                case 9: this.openQuickMenu(player); break;
            }
        }).catch(() => {});
    },

    openAllStancePickerMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const form = createAAIPMenu("Mode Tempur SEMUA Bot")
            .body("§fPilih mode tempur untuk diterapkan ke §eSEMUA bot sekaligus§f:")
            .button("§a[PEACE] §fSemua Damai")
            .button("§b[STEADY] §fSemua Seimbang & Taktis")
            .button("§e[AGRESIF] §fSemua Pemburu + Shadow Wisp Drones")
            .button("§c[NIGHTMARE] §fSemua Dreadnought + Mothership Fleet")
            .button("§7[<] §fKembali");
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            const map = ["peace", "steady", "agresif", "nightmare"];
            if (res.selection < 4) this.fleet.setAllBotsStance(map[res.selection], player);
            this.openControlAllBotsMenu(player);
        }).catch(() => {});
    },

    openCombatMenu(player) {
        if (!player?.isValid) return;
        const stanceKey = this.combatStance || "steady";
        const stanceLbl = STANCE_LABELS[stanceKey] || "§bSTEADY";

        const form = createAAIPMenu(tr("AAIP - Mode & Gear Tempur", "AAIP - Combat Modes & Gear"))
            .body(
                tr(
                    "§fMode Aktif: " + stanceLbl + "\n§7AirCombat dan MountCombat dapat aktif bersamaan sesuai medan.",
                    "§fActive Stance: " + stanceLbl + "\n§7AirCombat and MountCombat work together depending on terrain."
                )
            )
            .button(tr("§e[MODE] §fPilih Mode Tempur: ", "§e[STANCE] §fSelect Combat Stance: ") + stanceLbl)
            .button("§fAirCombat (Sky-Rider Ghast): " + (this.elytraCombatEnabled ? "§a[ON]" : "§c[OFF]"))
            .button("§fMountCombat & Ground: " + (this.adaptiveCombatEnabled ? "§a[ON]" : "§c[OFF]"))
            .button("§fMothership Drones (Agresif/NM): " + (this.allyDronesEnabled !== false ? "§a[ON]" : "§c[OFF]"))
            .button(tr("§fBoss Air Guard (Warden/Wither): ", "§fBoss Air Guard (Warden/Wither): ") + (this.wardenEmergencyFlight ? "§a[ON]" : "§c[OFF]"))
            .button("§fWaterCombat (Trident): " + (this.aquaticCombatEnabled ? "§a[ON]" : "§c[OFF]"))
            .button("§fSafe Player (Anti-FF): " + (this.safePlayerMode ? "§a[ON]" : "§c[OFF]"))
            .button(tr("§c[AKSI] §fHeroic Rescue / Duel / Buru Player", "§c[ACTION] §fHeroic Rescue / Duel / Hunt Player"))
            .button(tr("§7[<] §fKembali ke Menu Utama", "§7[<] §fBack to Main Menu"));

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.openStancePickerMenu(player); break;
                case 1:
                    this.setElytraCombatEnabled(!this.elytraCombatEnabled, player);
                    this.openCombatMenu(player);
                    break;
                case 2:
                    this.setAdaptiveCombatEnabled(!this.adaptiveCombatEnabled, player);
                    this.openCombatMenu(player);
                    break;
                case 3:
                    this.setAllyDronesEnabled(!(this.allyDronesEnabled !== false), player);
                    this.openCombatMenu(player);
                    break;
                case 4:
                    this.setWardenEmergencyFlight(!this.wardenEmergencyFlight, player);
                    this.openCombatMenu(player);
                    break;
                case 5:
                    this.setAquaticCombatEnabled(!this.aquaticCombatEnabled, player);
                    this.openCombatMenu(player);
                    break;
                case 6:
                    this.setSafePlayerMode(!this.safePlayerMode, player);
                    this.openCombatMenu(player);
                    break;
                case 7: this.openTerminatorTargetMenu(player); break;
                case 8: this.openQuickMenu(player); break;
            }
        }).catch(() => {});
    },

    openStancePickerMenu(player) {
        if (!player?.isValid) return;
        const cur = this.combatStance || "steady";
        const mark = (k) => (cur === k ? tr(" §a(AKTIF)", " §a(ACTIVE)") : "");
        const form = createAAIPMenu(tr("AAIP - Pilih 4 Mode Tempur", "AAIP - Choose Combat Stance"))
            .body(
                tr(
                    "§aPEACE§7: Damai, tidak serang duluan, hanya bela diri.\n§bSTEADY§7: Seimbang (default), semua sistem adaptif aktif normal.\n§eAGRESIF§7: Radar luas, cepat Rage, sapu mob jauh dari player.\n§cNIGHTMARE§7: Dreadnought Happy Ghast penuh, lindungi pemberi perintah & netral ke player lain kecuali diserang.",
                    "§aPEACE§7: Passive, never attacks first, self-defense only.\n§bSTEADY§7: Balanced default with all adaptive modules active.\n§eAGRESIF§7: Wide radar, faster Rage, clears distant mobs.\n§cNIGHTMARE§7: Full Dreadnought Happy Ghast support; neutral to other players unless provoked."
                )
            )
            .button(tr("§a[PEACE] §fDamai / Realistis", "§a[PEACE] §fPassive / Realistic") + mark("peace"))
            .button(tr("§b[STEADY] §fSeimbang / Taktis", "§b[STEADY] §fBalanced / Tactical") + mark("steady"))
            .button(tr("§e[AGRESIF] §fPemburu / Raid", "§e[AGRESIF] §fHunter / Raid") + mark("agresif"))
            .button(tr("§c[NIGHTMARE] §fDreadnought Ghast", "§c[NIGHTMARE] §fDreadnought Ghast") + mark("nightmare"))
            .button(tr("§7[<] §fKembali", "§7[<] §fBack"));

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            const map = ["peace", "steady", "agresif", "nightmare"];
            if (res.selection < 4) {
                this.setCombatStance(map[res.selection], player);
            }
            this.openCombatMenu(player);
        }).catch(() => {});
    },

    openTasksMenu(player) {
        if (!player?.isValid) return;
        const form = createAAIPMenu(tr("AAIP - Tugas & Mode Kerja", "AAIP - Tasks & Work Modes"))
            .body(tr("§fTugas sekarang: §e", "§fCurrent task: §e") + this.mode + "\n" + tr("§7Bodyguard permanen dan otomatis TP kembali jika mati.", "§7Bodyguard stays active and returns automatically after respawn."))
            .button(tr("§a[GUARD] §fBodyguard (Kawal & Lindungi Aku)", "§a[GUARD] §fBodyguard (Escort & Protect Me)"))
            .button(tr("§b[AFK] §fAFK Farm / Load Chunk di Sini", "§b[AFK] §fAFK Farm / Chunk Loader Here"))
            .button(tr("§e[KAYU] §fTebang Kayu (Logging)", "§e[WOOD] §fChop Trees (Logging)"))
            .button(tr("§f[MINING] §fMining Batu / Coal / Iron / Diamond", "§f[MINING] §fMine Stone / Coal / Iron / Diamond"))
            .button(tr("§e[HUNT] §fBerburu Hewan (Hunt)", "§e[HUNT] §fHunt Animals"))
            .button(tr("§a[FREE] §fSurvival Otomatis Bebas", "§a[FREE] §fAutonomous Free Survival"))
            .button(tr("§7[<] §fKembali ke Menu Utama", "§7[<] §fBack to Main Menu"));

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.setMode("bodyguard", player, 0, "all", true); break;
                case 1: this.teleportToPlayer(player); this.setMode("afk", player, 0, "all", true); break;
                case 2: this.setMode("logging", player, 240, "all", true); break;
                case 3: this.openOreMenu(player); break;
                case 4: this.setMode("hunt", player, 240, "all", true); break;
                case 5: this.setMode("free", player, 0, "all", true); break;
                case 6: this.openQuickMenu(player); break;
            }
        }).catch(() => {});
    },

    openAutoMenu(player) {
        if (!player?.isValid) return;
        const form = createAAIPMenu(tr("AAIP - Otomatisasi & Chest", "AAIP - Automation & Chests"))
            .body(
                "§fMilestone: " + (this.milestoneLoop?.active ? ("§aON (#" + (this.milestoneLoop.cyclesDone || 0) + " -> " + this.milestoneLoop.zoneName + ")") : "§7OFF") + "\n" +
                tr("§fSiklus Chest: ", "§fChest Haul Loop: ") + (this.haulConfig ? ("§aON (#" + this.haulConfig.cyclesDone + ")") : "§7OFF")
            )
            .button(tr("§a[MILESTONE] §fMilestone Rekursif -> Chest Zona Aman", "§a[MILESTONE] §fAuto Milestone -> Safe Zone Chest"))
            .button(tr("§e[SIKLUS] §fSiklus Tambang / Steak -> Chest", "§e[HAUL] §fResource / Steak Haul Loop -> Chest"))
            .button(tr("§7[<] §fKembali ke Menu Utama", "§7[<] §fBack to Main Menu"));

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection === 0) this.openMilestoneLoopMenu(player);
            else if (res.selection === 1) this.openHaulLoopMenu(player);
            else this.openQuickMenu(player);
        }).catch(() => {});
    },

    openSystemMenu(player) {
        if (!player?.isValid) return;
        const lang = getLang();
        const hudOn = !!this.hudSubscribers?.has?.(player.name);
        const lkOn = this.lootKeeperEnabled !== false;
        const form = createAAIPMenu(tr("AAIP - Sistem & Pengaturan", "AAIP - System & Settings"))
            .body(
                "§fAddon: §bAdaptation AI Players (BDS)\n" +
                tr("§fBahasa: ", "§fLanguage: ") + (lang === "en" ? "§aEnglish (EN)" : "§aIndonesia (ID)") + "\n" +
                tr("§fLLM Aktif: §b", "§fActive LLM: §b") + this.bridge.getActiveProviderLabel() + "\n" +
                "§fDebug Verbose Chat: " + (this.verboseChatEnabled ? "§a[ON]" : "§c[OFF]") + "\n" +
                "§fLive Operator HUD: " + (hudOn ? "§a[ON]" : "§c[OFF]") + " §7| §fLoot-Keeper: " + (lkOn ? "§a[ON]" : "§c[OFF]") + "\n" +
                tr("§7Tips: Ketik §e!hud§7, §e!memory§7, §e!failsafe§7, §e!ingat <nama>§7.", "§7Tip: Type §e!hud§7, §e!memory§7, §e!failsafe§7, §e!ingat <name>§7.")
            )
            .button("§d[LANG] §f" + tr("Bahasa: ", "Language: ") + (lang === "en" ? "§aEnglish (EN)" : "§aIndonesia (ID)"))
            .button("§fDebug Verbose Chat: " + (this.verboseChatEnabled ? "§a[ON]" : "§c[OFF]"))
            .button("§b[HUD] §fLive Operator ActionBar: " + (hudOn ? "§a[ON]" : "§c[OFF]"))
            .button("§6[LOOT] §fAuto Loot-Keeper (Player Mati): " + (lkOn ? "§a[ON]" : "§c[OFF]"))
            .button(tr("§b[AI] §fPengaturan LLM & API Key", "§b[AI] §fLLM & API Key Settings"))
            .button(tr("§e[STICK] §fAmbil AAIP Console Stick", "§e[STICK] §fGet AAIP Console Stick"))
            .button(tr("§b[INFO] §fCetak Ringkasan Tas & Status ke Chat", "§b[INFO] §fPrint Bag & Status to Chat"))
            .button(tr("§7[<] §fKembali ke Menu Utama", "§7[<] §fBack to Main Menu"));

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection === 0) {
                this.setBotLanguage(lang === "en" ? "id" : "en", player);
                this.openSystemMenu(player);
            } else if (res.selection === 1) {
                this.setVerboseChatEnabled(!this.verboseChatEnabled, player);
                this.openSystemMenu(player);
            } else if (res.selection === 2) {
                this.toggleOperatorHud(player);
                this.openSystemMenu(player);
            } else if (res.selection === 3) {
                this.setLootKeeperEnabled(!lkOn, player);
                this.openSystemMenu(player);
            } else if (res.selection === 4) {
                this.openLLMConfigMenu(player);
            } else if (res.selection === 5) {
                ConsoleManager.giveConsoleStick(player, true);
            } else if (res.selection === 6) {
                const loc = this.bot.location;
                const hp = Math.round(this.bot.getComponent("minecraft:health")?.currentValue ?? 20);
                player.sendMessage(
                    "§b[AAIP Status] §f" + this.getBotName() + " | HP:" + hp + "/20 | Mode:" + (this.combatStance || "steady").toUpperCase()
                    + " | " + tr("Tugas:", "Task:") + this.mode + " | Pos:X:" + Math.floor(loc.x) + " Y:" + Math.floor(loc.y) + " Z:" + Math.floor(loc.z)
                    + "\n" + tr("§7Tas: ", "§7Bag: ") + this.getInventorySummary()
                );
            } else {
                this.openQuickMenu(player);
            }
        }).catch(() => {});
    },

    // Operator-only LLM settings menu (stored in world dynamic properties).
    openLLMConfigMenu(player) {
        if (!player?.isValid) return;
        if (!ConsoleManager.isOperator(player)) {
            player.sendMessage(tr("§c[AAIP] Hanya Operator (OP) yang boleh mengubah API Key LLM.", "§c[AAIP] Only Operators (OP) can edit LLM API keys."));
            return;
        }
        if (!isOnlineTransportAvailable()) {
            const offlineForm = createAAIPMenu(tr("AAIP - Mode AI Lokal (Offline)", "AAIP - Local AI Mode (Offline)"))
                .body(
                    tr(
                        "§aStatus: Edisi Beta APIs Lokal (Tanpa API Key)\n\n§7Chat perintah lokal, Co-Op bantu mining/tebang kayu, dan otak survival mandiri bekerja otomatis tanpa internet.\n\n§fContoh chat langsung:\n§e- Ahmad ikut aku\n- Ahmad kawal aku\n- Ahmad mining diamond\n- Ahmad tebang kayu\n- Ahmad pulang\n- !cari obsidian\n- !all agresif",
                        "§aStatus: Beta APIs Local Edition (No API Key)\n\n§7Local chat commands, Co-Op mining/logging assist, and the offline survival brain run automatically without internet.\n\n§fChat examples:\n§e- Ahmad follow me\n- Ahmad guard me\n- Ahmad mine diamond\n- Ahmad chop wood\n- Ahmad go home\n- !cari obsidian\n- !all agresif"
                    )
                )
                .button(tr("§7[<] §fKembali", "§7[<] §fBack"));
            offlineForm.show(player).then(() => {
                if (this.isOnline()) this.openSystemMenu(player);
                else this.openQuickMenu(player);
            }).catch(() => {});
            return;
        }
        const cfg = this.bridge.loadLLMConfig();
        const form = createAAIPMenu(tr("AAIP - Pengaturan LLM & API Key", "AAIP - LLM & API Key Settings"))
            .body(
                this.bridge.getProviderStatusLines() + "\n\n" +
                tr(
                    "§7API Key disimpan di database world (tidak ada di file script).\n§7Bisa juga diisi lewat konsol BDS: §escriptevent llm:setkey groq <KEY>",
                    "§7API keys live in world storage (never hardcoded in scripts).\n§7You can also set them from BDS console: §escriptevent llm:setkey groq <KEY>"
                )
            )
            .button("§fLLM Online: " + (cfg.llmEnabled ? "§a[ON]" : "§c[OFF]"))
            .button(tr("§b[KEYS] §fIsi / Ubah Groq & Gemini API Key", "§b[KEYS] §fSet / Edit Groq & Gemini API Keys"))
            .button(tr("§d[CUSTOM] §fProvider OpenAI Custom (OpenRouter/Ollama)", "§d[CUSTOM] §fCustom OpenAI Provider (OpenRouter/Ollama)"))
            .button(tr("§a[TEST] §fTes Koneksi LLM Sekarang", "§a[TEST] §fTest LLM Connection Now"))
            .button(tr("§7[<] §fKembali", "§7[<] §fBack"));

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection === 0) {
                this.bridge.saveLLMConfig({ llmEnabled: !cfg.llmEnabled });
                player.sendMessage("§b[LLM] §fLLM Online: " + (!cfg.llmEnabled ? "§aON" : "§cOFF"));
                this.openLLMConfigMenu(player);
            } else if (res.selection === 1) {
                this.openLLMEditKeysModal(player);
            } else if (res.selection === 2) {
                this.openLLMCustomProviderModal(player);
            } else if (res.selection === 3) {
                this.bridge.testLLMConnection(player);
            } else {
                if (this.isOnline()) this.openSystemMenu(player);
                else this.openQuickMenu(player);
            }
        }).catch(() => {});
    },

    openLLMEditKeysModal(player) {
        if (!player?.isValid || !ConsoleManager.isOperator(player)) return;
        const cfg = this.bridge.loadLLMConfig();
        const hint = (k) => (k && k.length > 6 ? "Sudah terisi (kosongkan = tetap, ketik CLEAR = hapus)" : "Tempel API Key di sini...");
        const modal = new ModalFormData()
            .title("AAIP - Groq & Gemini API Key")
            .textField("Groq API Key", hint(cfg.groqKey), { defaultValue: "" })
            .textField("Model Groq", "Contoh: qwen/qwen3.8-27b", { defaultValue: cfg.groqModel || "qwen/qwen3.8-27b" })
            .textField("Gemini API Key 1", hint(cfg.geminiKey1), { defaultValue: "" })
            .textField("Gemini API Key 2 (Cadangan)", hint(cfg.geminiKey2), { defaultValue: "" })
            .textField("Model Gemini Utama", "Contoh: gemini-flash-lite-latest", { defaultValue: cfg.geminiModel || "gemini-flash-lite-latest" });

        modal.show(player).then((mr) => {
            if (mr.canceled || !mr.formValues) return;
            const patch = {};
            const applyKey = (field, raw) => {
                const v = String(raw || "").trim();
                if (!v) return;
                patch[field] = v.toUpperCase() === "CLEAR" ? "" : v;
            };
            applyKey("groqKey", mr.formValues[0]);
            const gm = String(mr.formValues[1] || "").trim();
            if (gm) patch.groqModel = gm;
            applyKey("geminiKey1", mr.formValues[2]);
            applyKey("geminiKey2", mr.formValues[3]);
            const gemM = String(mr.formValues[4] || "").trim();
            if (gemM) patch.geminiModel = gemM;
            this.bridge.saveLLMConfig(patch);
            player.sendMessage("§a[LLM] §fPengaturan Groq & Gemini disimpan! Provider aktif: §b" + this.bridge.getActiveProviderLabel());
            this.openLLMConfigMenu(player);
        }).catch(() => {});
    },

    openLLMCustomProviderModal(player) {
        if (!player?.isValid || !ConsoleManager.isOperator(player)) return;
        const cfg = this.bridge.loadLLMConfig();
        const modal = new ModalFormData()
            .title("AAIP - Custom OpenAI Endpoint")
            .textField("Label Provider", "Contoh: OpenRouter / DeepSeek / Ollama", { defaultValue: cfg.customLabel || "Custom OpenAI" })
            .textField("Endpoint URL (kosongkan/CLEAR untuk matikan)", "https://openrouter.ai/api/v1/chat/completions", { defaultValue: cfg.customUrl || "" })
            .textField("Model Name", "Contoh: deepseek/deepseek-chat", { defaultValue: cfg.customModel || "" })
            .textField("API Key (kosongkan = tetap, CLEAR = hapus)", cfg.customKey ? "Sudah terisi" : "Tempel API Key...", { defaultValue: "" });

        modal.show(player).then((mr) => {
            if (mr.canceled || !mr.formValues) return;
            const patch = {};
            const lbl = String(mr.formValues[0] || "").trim();
            if (lbl) patch.customLabel = lbl;
            const url = String(mr.formValues[1] || "").trim();
            patch.customUrl = url.toUpperCase() === "CLEAR" ? "" : url;
            const mod = String(mr.formValues[2] || "").trim();
            patch.customModel = mod.toUpperCase() === "CLEAR" ? "" : mod;
            const key = String(mr.formValues[3] || "").trim();
            if (key) patch.customKey = key.toUpperCase() === "CLEAR" ? "" : key;
            this.bridge.saveLLMConfig(patch);
            player.sendMessage("§a[LLM] §fCustom Provider disimpan! Provider aktif: §b" + this.bridge.getActiveProviderLabel());
            this.openLLMConfigMenu(player);
        }).catch(() => {});
    },

    openTerminatorTargetMenu(player) {
        if (!player?.isValid) return;
        const form = createAAIPMenu("AAIP - Nightmare & Aksi Khusus")
            .body(
                "§fMode Nightmare: " + (this.destructiveModeEnabled ? "§c[ON]" : "§7[OFF]")
                + " §7| §fSafe Player: " + (this.safePlayerMode ? "§a[ON]" : "§c[OFF]")
                + "\n§fTarget Kunci: " + (this.terminatorTargetPlayerName ? ("§c" + this.terminatorTargetPlayerName) : "§7Tidak ada (Netral ke player lain)")
                + "\n§fDilindungi: §a" + (this.destructiveCommanderName || this.bodyguardOwnerName || "tidak ada")
                + "\n§7Player Creative otomatis di-skip & Zona Aman terlindungi."
            );
        const actions = [];
        form.button("§e[RESCUE] §fHeroic Rescue! (Turun dari Langit)");
        actions.push(() => this.startHeroicRescue(player));
        form.button("§c[DUEL] §fAyo Kita Duel 1v1! (Lawan Aku)");
        actions.push(() => this.startTerminatorKillPlayer(player.name, player, true));
        form.button("§e[PURGE] §fBasmi Semua Mob di Sekitar");
        actions.push(() => this.startDestructiveMobPurge(player));
        if (this.terminatorTargetPlayerName || this.destructiveModeEnabled) {
            form.button("§a[STOP] §fStop Duel & Kembali ke Mode STEADY");
            actions.push(() => this.setCombatStance("steady", player));
        }
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || p.id === this.bot?.id || p.id === player.id) continue;
                const isCr = this.isPlayerCreativeOrSpectator(p);
                form.button("§c[BURU] §fBuru Player: §e" + p.name + (isCr ? " §7(Creative)" : ""));
                actions.push(() => this.startTerminatorKillPlayer(p.name, player, false));
            }
        } catch {}
        form.button("§7[<] §fKembali");
        actions.push(() => this.openCombatMenu(player));

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            const fn = actions[res.selection];
            if (fn) fn();
        }).catch(() => {});
    },

    openMilestoneLoopMenu(player) {
        if (!player?.isValid) return;
        const zoneOpts = [];
        const zoneLabels = [];
        for (const z of this.safeZones) {
            zoneOpts.push(z.id);
            zoneLabels.push("[ZONA] " + z.name + " (X:" + z.minX + ".." + z.maxX + " Z:" + z.minZ + ".." + z.maxZ + ")");
        }
        if (this.homeLocation) {
            zoneOpts.push("home");
            zoneLabels.push("[BASE] Rumah (X:" + this.homeLocation.x + " Y:" + this.homeLocation.y + " Z:" + this.homeLocation.z + ")");
        }
        if (zoneOpts.length === 0) {
            player.sendMessage("§e[Milestone] §fBuat §aZona Aman Rumah§f dulu agar " + this.getBotName() + " tahu lokasi chest rumahmu!");
            this.openSafeZoneMenu(player);
            return;
        }
        const prog = this.getProgressionInfo();
        const curIdx = this.milestoneLoop?.zoneId ? Math.max(0, zoneOpts.indexOf(this.milestoneLoop.zoneId)) : 0;
        const modal = new ModalFormData()
            .title("AAIP - Milestone Rekursif")
            .dropdown(
                "Tahap: " + prog.stage + " | 0% ubah blok rumah\nPilih Zona Aman / Chest Tujuan",
                zoneLabels,
                { defaultValueIndex: curIdx }
            )
            .toggle("Matikan Milestone Rekursif (kembali ke Free)", { defaultValue: false });

        modal.show(player).then((mr) => {
            if (mr.canceled || !mr.formValues) return;
            if (mr.formValues[1]) {
                this.stopMilestoneLoop("Dimatikan dari menu -> kembali ke Free.", player);
                return;
            }
            const zKey = zoneOpts[Number(mr.formValues[0]) || 0] || "";
            this.startMilestoneLoop(zKey, player);
        }).catch(() => {});
    },

    openHaulLoopMenu(player) {
        if (!player?.isValid) return;
        const l = player.location;
        const defCoord = this.homeLocation
            ? (this.homeLocation.x + " " + this.homeLocation.y + " " + this.homeLocation.z)
            : (Math.floor(l.x) + " " + Math.floor(l.y) + " " + Math.floor(l.z));
        const resOpts = ["diamond", "iron", "gold", "redstone", "lapis", "coal", "stone", "wood", "steak", "food", "pork", "mutton", "chicken", "fish"];
        const resLabels = [
            "Diamond (Y:-54)", "Iron (Y:16)", "Gold (Y:-16)", "Redstone (Y:-54)", "Lapis (Y:0)",
            "Coal", tr("Batu (Cobble)", "Stone (Cobble)"), tr("Kayu (Log)", "Wood (Log)"),
            tr("Steak / Daging Sapi (Masak & Setor)", "Steak / Beef (Cook & Deposit)"),
            tr("Makanan Campuran (Sapi/Babi/Ayam/Ikan)", "Mixed Food (Cow/Pig/Chicken/Fish)"),
            tr("Daging Babi (Porkchop)", "Porkchop"), tr("Daging Domba (Mutton)", "Mutton"),
            tr("Daging Ayam (Chicken)", "Chicken"), tr("Ikan (Salmon/Cod)", "Fish (Salmon/Cod)")
        ];

        const zoneIds = [];
        const zoneLabels = [];
        for (let i = 0; i < this.safeZones.length; i++) {
            const z = this.safeZones[i];
            const cx = Math.floor((z.minX + z.maxX) / 2);
            const cz = Math.floor((z.minZ + z.maxZ) / 2);
            zoneIds.push(z.id);
            zoneLabels.push("[ZONA " + (i + 1) + "] " + z.name + " (X:" + cx + " Z:" + cz + ")");
        }
        if (this.homeLocation) {
            zoneIds.push("home");
            zoneLabels.push("[BASE] " + tr("Base Rumah", "Home Base") + " (X:" + this.homeLocation.x + " Z:" + this.homeLocation.z + ")");
        }
        zoneIds.push("manual");
        zoneLabels.push(tr("[MANUAL] Pakai Koordinat di Bawah", "[MANUAL] Use Coordinates Below"));

        const modal = new ModalFormData()
            .title(tr("AAIP - Siklus Resource -> Chest", "AAIP - Resource Haul Loop -> Chest"))
            .dropdown(tr("Target Resource / Makanan", "Target Resource / Food"), resLabels, { defaultValueIndex: 0 })
            .dropdown(tr("Zona Aman / Tujuan Chest (auto fallback jika penuh)", "Destination Safe Zone / Chest (auto fallback if full)"), zoneLabels, { defaultValueIndex: 0 })
            .textField(tr("Koordinat Manual (dipakai jika pilih [MANUAL])", "Manual Coordinates (used when [MANUAL] is selected)"), "Contoh: 120 64 -80", { defaultValue: defCoord })
            .textField(tr("Target per Siklus (kosong = otomatis)", "Target per Cycle (blank = auto)"), tr("Contoh: 1 stack atau 20", "Example: 1 stack or 20"), { defaultValue: "" })
            .toggle(tr("Hentikan Siklus Aktif (centang untuk STOP)", "Stop Active Haul Loop"), { defaultValue: false });

        modal.show(player).then((mr) => {
            if (mr.canceled || !mr.formValues) return;
            if (mr.formValues[4]) {
                this.setMode("stop_haul", player, 0, "all", false, true);
                return;
            }
            const resKey = resOpts[Number(mr.formValues[0]) || 0] || "diamond";
            const chosenZoneId = zoneIds[Number(mr.formValues[1]) || 0] || "manual";
            const coordStr = chosenZoneId === "manual" ? String(mr.formValues[2] || "").trim() : "";
            const rawQty = String(mr.formValues[3] || "").trim();
            const qtyPart = /^\d+$/.test(rawQty) ? ("target:" + rawQty) : rawQty;
            const q = [resKey, coordStr, qtyPart].filter(Boolean).join(" ");
            this.startHaulLoop(q, player, chosenZoneId);
        }).catch(() => {});
    },

    openSafeZoneMenu(player) {
        if (!player?.isValid) return;
        const p1 = this.pendingZonePos1.get(player.id);
        const l = player.location;
        const zoneLines = this.safeZones.length > 0
            ? this.safeZones.map((z, i) => (i + 1) + ". §e" + z.name + "§f: X:" + z.minX + ".." + z.maxX + " Z:" + z.minZ + ".." + z.maxZ).join("\n")
            : "§7Belum ada zona tersimpan.";

        const form = createAAIPMenu("AAIP - Zona Aman Rumah")
            .body(
                "§fPosisimu: §bX:" + Math.floor(l.x) + " Z:" + Math.floor(l.z) + "\n" +
                "§fPojok 1 (Pos 1): " + (p1 ? ("§aX:" + p1.x + " Z:" + p1.z) : "§7belum ditandai") + "\n" +
                "§fAnti-Hancur: " + (this.noBreakMode ? "§aON" : "§7OFF") +
                " §7| §fPerisai Creeper: " + (this.creeperZoneShield ? "§aON" : "§cOFF") +
                " §7| §fAuto-Heal: " + (this.creeperAutoRepair ? "§aON" : "§cOFF") + "\n\n" +
                "§fDaftar Zona (" + this.safeZones.length + "):\n" + zoneLines
            )
            .button("§a[POS 1] §fTandai Pojok 1 di Sini")
            .button(p1 ? "§b[POS 2] §fTandai Pojok 2 & Simpan Zona" : "§7[POS 2] Tandai Pos 1 dulu")
            .button("§e[RADIUS] §fBuat Zona Cepat (Custom Radius)")
            .button("§d[TERBANG] §fPergi / Terbang ke Zona... (" + this.safeZones.length + ")")
            .button("§fAnti-Hancur (Chest Saja): " + (this.noBreakMode ? "§a[ON]" : "§c[OFF]"))
            .button("§fPerisai Ledakan Zona: " + (this.creeperZoneShield ? "§a[ON]" : "§c[OFF]"))
            .button("§fMagic Auto-Heal Kawah: " + (this.creeperAutoRepair ? "§a[ON]" : "§c[OFF]"))
            .button("§c[HAPUS] §fHapus Zona Aman")
            .button("§7[<] §fKembali ke Menu Utama");

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection === 0) {
                this.setZonePos1(player);
            } else if (res.selection === 1) {
                if (!p1) {
                    player.sendMessage("§e[Zona Aman] §fTandai Pojok 1 dulu!");
                    return;
                }
                const modal = new ModalFormData()
                    .title("Simpan Zona Aman (Pos1 -> Pos2)")
                    .textField("Nama Zona Rumah", "Contoh: Rumah Utama", { defaultValue: "Rumah " + (this.safeZones.length + 1) });
                modal.show(player).then((mr) => {
                    if (mr.canceled) return;
                    this.setZonePos2(player, String(mr.formValues?.[0] || "").trim());
                }).catch(() => this.setZonePos2(player, ""));
            } else if (res.selection === 2) {
                const modal = new ModalFormData()
                    .title("Zona Aman Radius Custom")
                    .textField("Nama Zona", "Contoh: Base Utama", { defaultValue: "Rumah " + (this.safeZones.length + 1) })
                    .textField("Radius (5 - 200 blok)", "Contoh: 35", { defaultValue: "25" });
                modal.show(player).then((mr) => {
                    if (mr.canceled) return;
                    const nm = String(mr.formValues?.[0] || "").trim();
                    const rad = parseInt(String(mr.formValues?.[1] || "25"), 10) || 25;
                    this.addRadiusSafeZone(player, rad, nm);
                }).catch(() => {});
            } else if (res.selection === 3) {
                this.openGotoSafeZoneMenu(player);
            } else if (res.selection === 4) {
                this.setNoBreakMode(!this.noBreakMode, player);
                this.openSafeZoneMenu(player);
            } else if (res.selection === 5) {
                this.creeperZoneShield = !this.creeperZoneShield;
                this.saveSafeZones();
                world.sendMessage("§a[Zona Aman] §fPerisai Creeper: " + (this.creeperZoneShield ? "§a[ON]" : "§c[OFF]"));
                this.openSafeZoneMenu(player);
            } else if (res.selection === 6) {
                this.creeperAutoRepair = !this.creeperAutoRepair;
                this.saveSafeZones();
                world.sendMessage("§a[Zona Aman] §fMagic Auto-Heal Kawah: " + (this.creeperAutoRepair ? "§a[ON]" : "§c[OFF]"));
                this.openSafeZoneMenu(player);
            } else if (res.selection === 7) {
                this.openDeleteSafeZoneMenu(player);
            } else {
                this.openQuickMenu(player);
            }
        }).catch(() => {});
    },

    openGotoSafeZoneMenu(player) {
        if (!player?.isValid) return;
        if (this.safeZones.length === 0) {
            player.sendMessage("§e[Zona Aman] Belum ada Zona Aman yang ditandai! Buat Zona dulu.");
            return;
        }
        const bLoc = this.bot?.location;
        const form = createAAIPMenu("AAIP - Terbang ke Zona Aman")
            .body("§fPilih Zona Aman tujuan (" + this.getBotName() + " akan memanggil §dHappy Ghast §f& menunggumu ikut naik 10 detik):");
        for (const z of this.safeZones) {
            const cx = Math.floor((z.minX + z.maxX) / 2);
            const cz = Math.floor((z.minZ + z.maxZ) / 2);
            const dStr = bLoc ? (" ~" + Math.round(Math.hypot(bLoc.x - cx, bLoc.z - cz)) + "m") : "";
            form.button("§d[GHAST] §f" + z.name + " §7(X:" + cx + " Z:" + cz + dStr + ")");
        }
        form.button("§7[<] §fKembali");
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection >= this.safeZones.length) {
                this.openSafeZoneMenu(player);
                return;
            }
            const chosen = this.safeZones[res.selection];
            if (chosen) this.startGotoSafeZone(chosen, player);
        }).catch(() => {});
    },

    openDeleteSafeZoneMenu(player) {
        if (!player?.isValid) return;
        if (this.safeZones.length === 0) {
            player.sendMessage("§7[Zona Aman] Tidak ada zona untuk dihapus.");
            return;
        }
        const form = createAAIPMenu("AAIP - Hapus Zona Aman")
            .body("§fPilih zona rumah yang ingin dihapus:");
        for (const z of this.safeZones) {
            form.button("§c[X] §f" + z.name + " §7(X:" + z.minX + ".." + z.maxX + ")");
        }
        form.button("§7[<] §fKembali");
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection >= this.safeZones.length) {
                this.openSafeZoneMenu(player);
                return;
            }
            const removed = this.safeZones.splice(res.selection, 1)[0];
            if (removed) {
                this.saveSafeZones();
                world.sendMessage("§e[Zona Aman] §fZona §c" + removed.name + " §ftelah dihapus.");
            }
        }).catch(() => {});
    },

    openOreMenu(player) {
        const ores = [
            { label: "§7[ORE] §fMining Batu (Cobble)", mode: "mining_stone" },
            { label: "§7[ORE] §fMining Coal", mode: "mining_coal" },
            { label: "§f[ORE] §fMining Iron (Y:16)", mode: "mining_iron" },
            { label: "§6[ORE] §fMining Copper", mode: "mining_copper" },
            { label: "§b[ORE] §fMining Lapis (Y:0)", mode: "mining_lapis" },
            { label: "§e[ORE] §fMining Gold (Y:-16)", mode: "mining_gold" },
            { label: "§c[ORE] §fMining Redstone (Y:-54)", mode: "mining_redstone" },
            { label: "§b[ORE] §fMining Diamond (Y:-54)", mode: "mining_diamond" },
            { label: "§a[ORE] §fMining Emerald", mode: "mining_emerald" }
        ];
        const form = createAAIPMenu("AAIP - Mining Ore");
        for (const o of ores) form.button(o.label);
        form.button("§7[<] §fKembali");
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection >= ores.length) {
                this.openTasksMenu(player);
                return;
            }
            const chosen = ores[res.selection];
            if (chosen) this.setMode(chosen.mode, player, 240, "all", true);
        }).catch(() => {});
    },

    // =========================================================================
    // MULTI-BOT & RENAME MENU (TAHAP 1 & 2)
    // =========================================================================
    openMultiBotMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const all = this.fleet.getAllBots();
        const form = createAAIPMenu("AAIP - Multi-Bot & Rename")
            .body(
                "§fBot Aktif di Menu: §d" + this.getBotName() + " §7(" + this.botId + ")\n" +
                "§fFraksi: " + WarManager.getTeamBadge(WarManager.getBotTeam(this.botId)) + "\n" +
                "§7Total: §a" + this.fleet.getOnlineBots().length + "/" + all.length + " §7online (maks 6 bot).\n" +
                "§7Tips: Jongkok + Klik Kanan bot mana saja untuk langsung kelola bot itu!"
            )
            .button("§a[+] §fTambah & Spawn Bot Baru")
            .button("§b[RENAME] §fGanti Nama " + this.getBotName())
            .button("§e[PILIH] §fGanti Bot yang Dikontrol (" + all.length + " Bot)")
            .button("§d[ALL] §fKontrol & TP SEMUA Bot Sekaligus")
            .button("§c[HAPUS] §fHapus Bot Sekunder")
            .button("§f[INFO] §fCetak Daftar Armada ke Chat")
            .button("§7[<] §fKembali ke Menu Utama");

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection === 0) this.openCreateBotModal(player);
            else if (res.selection === 1) this.openRenameBotModal(player);
            else if (res.selection === 2) this.openSwitchBotMenu(player);
            else if (res.selection === 3) this.openControlAllBotsMenu(player);
            else if (res.selection === 4) this.openDeleteBotMenu(player);
            else if (res.selection === 5) player.sendMessage(this.fleet.formatBotsListReport());
            else this.openQuickMenu(player);
        }).catch(() => {});
    },

    openCreateBotModal(player) {
        if (!player?.isValid || !this.fleet) return;
        const teamChoices = ["0 - Netral"];
        for (let t = 1; t <= 10; t++) teamChoices.push(t + " - " + WarManager.getTeamName(t));
        const stances = ["steady", "agresif", "nightmare", "peace"];
        const modal = new ModalFormData()
            .title("Tambah Bot Baru")
            .textField("Nama Bot Baru:", "Contoh: Budi Ksatria", { defaultValue: "" })
            .dropdown("Fraksi / Team (0–10):", teamChoices, { defaultValueIndex: 0 })
            .dropdown("Mode Tempur Awal:", ["STEADY", "AGRESIF", "NIGHTMARE", "PEACE"], { defaultValueIndex: 0 });
        modal.show(player).then((res) => {
            if (res.canceled || !res.formValues) return;
            const nm = String(res.formValues[0] || "").trim();
            const team = Number(res.formValues[1]) || 0;
            const stance = stances[Number(res.formValues[2]) || 0] || "steady";
            if (!nm) {
                player.sendMessage("§c[Multi-Bot] Nama bot tidak boleh kosong!");
                return;
            }
            const created = this.fleet.createBot(nm, { team, stance }, player);
            if (created) created.openQuickMenu(player);
        }).catch(() => {});
    },

    openRenameBotModal(player) {
        if (!player?.isValid || !this.fleet) return;
        const modal = new ModalFormData()
            .title("Rename " + this.getBotName())
            .textField("Nama Baru untuk " + this.botId + ":", "Ketik nama baru...", { defaultValue: this.getBotName() });
        modal.show(player).then((res) => {
            if (res.canceled || !res.formValues) return;
            const nextName = String(res.formValues[0] || "").trim();
            if (nextName) this.fleet.renameBot(this.botId, nextName, player);
        }).catch(() => {});
    },

    openSwitchBotMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const all = this.fleet.getAllBots();
        const form = createAAIPMenu("Pilih Bot Aktif").body("§fPilih bot yang ingin kamu kendalikan di Admin Tool:");
        for (const b of all) {
            const st = b.isOnline() ? "§aON" : "§cOFF";
            const badge = WarManager.getTeamBadge(WarManager.getBotTeam(b.botId));
            form.button("§d" + b.getBotName() + " §7[" + st + "§7] " + badge);
        }
        form.button("§7[<] §fKembali");
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection >= all.length) { this.openMultiBotMenu(player); return; }
            const chosen = all[res.selection];
            if (chosen) {
                this.fleet.setSelectedBotForPlayer(player, chosen.botId);
                chosen.openQuickMenu(player);
            }
        }).catch(() => {});
    },

    openDeleteBotMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const deletable = this.fleet.getAllBots().filter((b) => b.botId !== "bot_1");
        if (deletable.length === 0) {
            player.sendMessage("§7[Multi-Bot] Belum ada bot sekunder untuk dihapus.");
            return;
        }
        const form = createAAIPMenu("Hapus Bot Sekunder").body("§cPilih bot yang ingin dihapus permanen dari daftar:");
        for (const b of deletable) form.button("§c[X] §f" + b.getBotName() + " §7(" + b.botId + ")");
        form.button("§7[<] §fKembali");
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection >= deletable.length) { this.openMultiBotMenu(player); return; }
            const chosen = deletable[res.selection];
            if (chosen) this.fleet.deleteBot(chosen.botId, player);
        }).catch(() => {});
    },

    // =========================================================================
    // 10-FACTION TEAM SYSTEM (TEAM 1–10), BOT DUEL & TEAM WAR MENU (TAHAP 3)
    // =========================================================================
    openFactionWarMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const myTeam = WarManager.getPlayerTeam(player.name);
        const botTeam = WarManager.getBotTeam(this.botId);
        const warState = WarManager.warActive ? "§4⚔ PERANG AKTIF!" : (WarManager.activeDuel ? "§e⚔ DUEL BOT AKTIF!" : "§aDamai");
        const form = createAAIPMenu("AAIP - Fraksi 1–10 & War")
            .body(
                "§fStatus: " + warState + "\n" +
                "§fFraksimu: " + WarManager.getTeamBadge(myTeam) + "\n" +
                "§fFraksi " + this.getBotName() + ": " + WarManager.getTeamBadge(botTeam) + "\n" +
                "§7Bisa pakai 2 sampai 10 Fraksi sekaligus (Player + Bot campur)!"
            )
            .button("§e[TEAM] §fAtur Fraksi Bot (" + this.getBotName() + ")")
            .button("§a[TEAM] §fAtur Fraksi Kamu (" + player.name + ")")
            .button("§b[NAMA] §fUbah Nama Fraksi (Team 1–10)")
            .button(WarManager.activeDuel ? "§c[STOP] §fHentikan Duel Bot 1v1" : "§6[DUEL] §fMulai Duel Bot vs Bot (1v1)")
            .button(WarManager.warActive ? "§c[STOP] §fHentikan Faction Team War" : "§4[WAR] §fMulai Faction Team War!")
            .button("§f[INFO] §fLihat Daftar Anggota Fraksi 1–10")
            .button("§7[<] §fKembali ke Menu Utama");

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection === 0) this.openTeamPickerMenu(player, "bot", this.botId);
            else if (res.selection === 1) this.openTeamPickerMenu(player, "player", player.name);
            else if (res.selection === 2) this.openRenameFactionModal(player);
            else if (res.selection === 3) {
                if (WarManager.activeDuel) WarManager.stopBotDuel("Dihentikan oleh " + player.name);
                else this.openBotDuelPickerModal(player);
            } else if (res.selection === 4) {
                if (WarManager.warActive) WarManager.stopTeamWar("Dihentikan oleh " + player.name);
                else this.openStartWarModal(player);
            } else if (res.selection === 5) {
                player.sendMessage(WarManager.formatTeamsChatReport());
            } else {
                this.openQuickMenu(player);
            }
        }).catch(() => {});
    },

    openTeamPickerMenu(player, kind, targetKey) {
        if (!player?.isValid) return;
        const form = createAAIPMenu("Pilih Fraksi (Team 0–10)")
            .body("§fPilih Fraksi untuk §e" + (kind === "bot" ? this.getBotName() : targetKey) + "§f:");
        for (let t = 0; t <= 10; t++) {
            form.button(WarManager.getTeamBadge(t));
        }
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (kind === "bot") WarManager.setBotTeam(targetKey, res.selection, player);
            else WarManager.setPlayerTeam(targetKey, res.selection, player);
            this.openFactionWarMenu(player);
        }).catch(() => {});
    },

    openRenameFactionModal(player) {
        if (!player?.isValid) return;
        const opts = [];
        for (let t = 1; t <= 10; t++) opts.push("Team " + t + " (" + WarManager.getTeamName(t) + ")");
        const modal = new ModalFormData()
            .title("Ubah Nama Fraksi")
            .dropdown("Pilih Nomor Team (1–10):", opts, { defaultValueIndex: 0 })
            .textField("Nama Fraksi Baru:", "Contoh: Kerajaan Api", { defaultValue: "" });
        modal.show(player).then((res) => {
            if (res.canceled || !res.formValues) return;
            const teamId = (Number(res.formValues[0]) || 0) + 1;
            const nm = String(res.formValues[1] || "").trim();
            if (nm) WarManager.setTeamName(teamId, nm, player);
        }).catch(() => {});
    },

    openBotDuelPickerModal(player) {
        if (!player?.isValid || !this.fleet) return;
        const online = this.fleet.getOnlineBots();
        if (online.length < 2) {
            player.sendMessage("§c[Duel Bot] Minimal harus ada 2 bot yang sedang online! Tambah bot dulu di menu [BOTS].");
            return;
        }
        const names = online.map((b) => b.getBotName() + " (" + (b.combatStance || "steady").toUpperCase() + ")");
        const modal = new ModalFormData()
            .title("Duel Bot vs Bot (1v1)")
            .dropdown("Petarung 1:", names, { defaultValueIndex: 0 })
            .dropdown("Petarung 2:", names, { defaultValueIndex: Math.min(1, names.length - 1) });
        modal.show(player).then((res) => {
            if (res.canceled || !res.formValues) return;
            const bA = online[Number(res.formValues[0]) || 0];
            const bB = online[Number(res.formValues[1]) || 0];
            WarManager.startBotDuel(bA, bB, player);
        }).catch(() => {});
    },

    openStartWarModal(player) {
        if (!player?.isValid) return;
        const modal = new ModalFormData()
            .title("Mulai Faction Team War")
            .textField("Target Kill Kemenangan (0 = tanpa batas):", "10", { defaultValue: "10" })
            .toggle("Arena Aman (0% hancurkan blok saat War)", { defaultValue: true });
        modal.show(player).then((res) => {
            if (res.canceled || !res.formValues) return;
            const goal = parseInt(String(res.formValues[0] || "10"), 10);
            const noBreak = !!res.formValues[1];
            WarManager.startTeamWar(Number.isFinite(goal) ? goal : 10, noBreak, player);
        }).catch(() => {});
    }
};
