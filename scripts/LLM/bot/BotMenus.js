import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { PACK_INFO } from "Config";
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

const ICON = {
    console: "textures/items/aaip_console_device",
    chat: "textures/items/book_writable",
    bag: "textures/blocks/chest_front",
    zone: "textures/items/compass_item",
    ghast: "textures/items/saddle",
    combat: "textures/items/diamond_sword",
    shield: "textures/items/iron_chestplate",
    tasks: "textures/items/diamond_pickaxe",
    axe: "textures/items/diamond_axe",
    hunt: "textures/items/beef_cooked",
    auto: "textures/blocks/crafting_table_top",
    bots: "textures/items/name_tag",
    war: "textures/items/crossbow_standby",
    system: "textures/items/redstone_dust",
    tp: "textures/items/ender_pearl",
    tpAll: "textures/items/ender_eye",
    add: "textures/items/emerald",
    remove: "textures/ui/cancel",
    back: "textures/items/arrow",
    clock: "textures/items/clock",
    globe: "textures/items/map",
    torch: "textures/blocks/torch_on",
    trident: "textures/items/trident",
    mace: "textures/items/mace",
    star: "textures/items/apple_golden",
    allay: "textures/items/echo_shard",
    bed: "textures/items/bed_red",
    stone: "textures/blocks/cobblestone",
    coal: "textures/items/coal",
    iron: "textures/items/iron_ingot",
    copper: "textures/items/copper_ingot",
    lapis: "textures/items/dye_powder_blue",
    gold: "textures/items/gold_ingot",
    redstone: "textures/items/redstone_dust",
    diamond: "textures/items/diamond",
    emerald: "textures/items/emerald"
};

// Operator UI menus for Adaptation AI Players (minimalist icon-first layout, ID & EN).
export const BotMenus = {
    openQuickMenu(player) {
        if (!player?.isValid) return;
        const online = this.isOnline();
        const form = createAAIPMenu(this.getBotName());
        if (!online) {
            form.body(
                tr(
                    "§fStatus: §cOffline\n§7Spawn bot di dekatmu untuk mulai bermain bersama. Ketik §e!consoleAAIP §7kalau item console hilang.",
                    "§fStatus: §cOffline\n§7Spawn the bot nearby to start playing together. Type §e!consoleAAIP §7if you lose the console item."
                )
            );
            form.button(tr("§aSpawn " + this.getBotName(), "§aSpawn " + this.getBotName()), ICON.add);
            form.button(tr("§dKelola Semua Bot", "§dManage All Bots"), ICON.bots);
            form.button(tr("§bInfo AI Lokal", "§bLocal AI Info"), ICON.chat);
            form.button(tr("§fBahasa: ", "§fLanguage: ") + (getLang() === "en" ? "§aEN" : "§aID"), ICON.globe);
            form.button(tr("§eAmbil Console", "§eGet Console Item"), ICON.console);
            form.show(player).then((res) => {
                if (res.canceled || res.selection === undefined) return;
                if (res.selection === 0) this.spawnAtPlayer(player);
                else if (res.selection === 1) this.openMultiBotMenu(player);
                else if (res.selection === 2) this.openLLMConfigMenu(player);
                else if (res.selection === 3) {
                    this.setBotLanguage(getLang() === "en" ? "id" : "en", player);
                    this.openQuickMenu(player);
                } else if (res.selection === 4) ConsoleManager.giveConsoleStick(player, true);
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
        const zoneCount = this.safeZones?.length || 0;

        form.body(
            "§aOnline §7| §cHP " + hp + "/20 §7| " + stanceLbl + " §7| " + teamBadge + "\n" +
            tr("§7Tugas: §f", "§7Task: §f") + this.mode + " §7| §7X:" + Math.floor(loc.x) + " Y:" + Math.floor(loc.y) + " Z:" + Math.floor(loc.z) + "\n" +
            tr("§7Armada: §d", "§7Fleet: §d") + fleetOnline + "/" + fleetTotal + " bot §7| §7Zona: §e" + zoneCount +
            (this.terminatorTargetPlayerName ? ("\n§cTarget: §e" + this.terminatorTargetPlayerName) : "")
        );

        form.button(tr("§bChat & Teleport", "§bChat & Teleport"), ICON.chat);
        form.button(tr("§6Tas Bot (Grid 9x6)", "§6Bot Inventory (9x6)"), ICON.bag);
        form.button(tr("§aZona & Terbang (" + zoneCount + ")", "§aZones & Travel (" + zoneCount + ")"), ICON.zone);
        form.button(tr("§eTempur · " + stanceKey.toUpperCase(), "§eCombat · " + stanceKey.toUpperCase()), ICON.combat);
        form.button(tr("§aTugas · " + this.mode, "§aTasks · " + this.mode), ICON.tasks);
        form.button(tr("§dArmada Bot (" + fleetOnline + "/" + fleetTotal + ")", "§dBot Fleet (" + fleetOnline + "/" + fleetTotal + ")"), ICON.bots);
        form.button(tr("§cFraksi & War", "§cFactions & War"), ICON.war);
        form.button(tr("§6Otomatisasi", "§6Automation"), ICON.auto);
        form.button(tr("§7Pengaturan", "§7Settings"), ICON.system);

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.openChatControlMenu(player); break;
                case 1: this.openBotInventoryGrid(player); break;
                case 2: this.openSafeZoneMenu(player); break;
                case 3: this.openCombatMenu(player); break;
                case 4: this.openTasksMenu(player); break;
                case 5: this.openMultiBotMenu(player); break;
                case 6: this.openFactionWarMenu(player); break;
                case 7: this.openAutoMenu(player); break;
                case 8: this.openSystemMenu(player); break;
            }
        }).catch(() => {});
    },

    openChatControlMenu(player) {
        if (!player?.isValid) return;
        const bName = this.getBotName();
        const form = createAAIPMenu(tr("Chat & TP · ", "Chat & TP · ") + bName)
            .body(tr("§7Kirim perintah, pindahkan bot, atau atur seluruh armada dari satu tempat.", "§7Send orders, move bots, or control the whole fleet from one place."))
            .button(tr("§bKirim Pesan ke " + bName, "§bMessage " + bName), ICON.chat)
            .button(tr("§aTP " + bName + " ke Target", "§aTP " + bName + " to Target"), ICON.tp)
            .button(tr("§aTP Semua Bot ke Target", "§aTP All Bots to Target"), ICON.tpAll)
            .button(tr("§dKontrol Semua Bot", "§dControl All Bots"), ICON.console)
            .button(tr("§eAmbil Loot " + bName, "§eCollect " + bName + " Loot"), ICON.bag)
            .button(tr("§bSegarkan Visual Bot", "§bRefresh Bot Visual"), ICON.clock)
            .button(tr("§cDespawn " + bName, "§cDespawn " + bName), ICON.remove)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.bridge.openChatForm(player, this.botId); break;
                case 1: this.openTeleportTargetMenu(player, false); break;
                case 2: this.openTeleportTargetMenu(player, true); break;
                case 3: this.openControlAllBotsMenu(player); break;
                case 4: this.dropLoot(player, "all"); break;
                case 5: this.refreshBotVisualInPlace(null, null, player, "menu_fix"); break;
                case 6: this.despawn(player); break;
                case 7: this.openQuickMenu(player); break;
            }
        }).catch(() => {});
    },

    openTeleportTargetMenu(player, teleportAll = false) {
        if (!player?.isValid) return;
        const targets = [];
        targets.push({ entity: player, label: "§a" + player.name + " §7(Posismu)", icon: ICON.tp });
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || p.id === player.id) continue;
                if (this.fleet?.isBotEntity?.(p)) continue;
                targets.push({ entity: p, label: "§b" + p.name + " §7(Player)", icon: ICON.bots });
            }
        } catch {}
        for (const inst of (this.fleet?.getOnlineBots?.() || [])) {
            if (!teleportAll && inst.botId === this.botId) continue;
            targets.push({
                entity: inst.bot,
                label: "§d" + inst.getBotName() + " " + WarManager.getTeamBadge(WarManager.getBotTeam(inst.botId)),
                icon: ICON.console
            });
        }

        const form = createAAIPMenu(teleportAll ? tr("TP Semua Bot", "TP All Bots") : ("TP " + this.getBotName()))
            .body(
                teleportAll
                    ? tr("§7Pilih tujuan untuk memindahkan semua bot yang sedang aktif.", "§7Pick a destination to teleport all online bots.")
                    : tr("§7Pilih tujuan untuk memindahkan " + this.getBotName() + ".", "§7Pick a destination to teleport " + this.getBotName() + ".")
            );
        for (const t of targets) form.button(t.label, t.icon);
        form.button(tr("§7Kembali", "§7Back"), ICON.back);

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
                player.sendMessage("§a[TP] §d" + this.getBotName() + " §fdipindahkan ke dekat §e" + (chosen.entity.name || "target") + "§f.");
            }
        }).catch(() => {});
    },

    openControlAllBotsMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const onCnt = this.fleet.getOnlineBots().length;
        const totCnt = this.fleet.getAllBots().length;
        const form = createAAIPMenu(tr("Semua Bot (", "All Bots (") + onCnt + "/" + totCnt + ")")
            .body(tr("§7Satu klik untuk memberi perintah ke seluruh bot sekaligus.", "§7One click to issue orders to every bot at once."))
            .button(tr("§aTP Semua Bot ke Target", "§aTP All Bots to Target"), ICON.tpAll)
            .button(tr("§eUbah Stance Semua Bot", "§eSet Stance for All Bots"), ICON.combat)
            .button(tr("§bSemua Ikut Aku (Follow)", "§bAll Follow Me"), ICON.tp)
            .button(tr("§6Semua Kawal Aku (Guard)", "§6All Guard Me"), ICON.shield)
            .button(tr("§aSemua Survival Mandiri", "§aAll Free Survival"), ICON.tasks)
            .button(tr("§7Semua Diam (AFK)", "§7All Standby (AFK)"), ICON.clock)
            .button(tr("§dSemua Pulang ke Base", "§dAll Return Home"), ICON.bed)
            .button(tr("§aSpawn Semua Bot Offline", "§aSpawn Offline Bots"), ICON.add)
            .button(tr("§cDespawn Semua Bot", "§cDespawn All Bots"), ICON.remove)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.openTeleportTargetMenu(player, true); break;
                case 1: this.openAllStancePickerMenu(player); break;
                case 2: this.fleet.setAllBotsMode("follow", player, 600, "all"); break;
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
        const form = createAAIPMenu(tr("Stance Semua Bot", "All Bots Stance"))
            .body(tr("§7Pilih gaya tempur yang langsung diterapkan ke semua bot.", "§7Pick a combat stance to apply to every bot."))
            .button("§aPEACE §7· Damai", ICON.bed)
            .button("§bSTEADY §7· Taktis", ICON.shield)
            .button("§eAGRESIF §7· Pemburu + Drone", ICON.combat)
            .button("§cNIGHTMARE §7· Dreadnought", ICON.mace)
            .button(tr("§7Kembali", "§7Back"), ICON.back);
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

        const form = createAAIPMenu(tr("Tempur · ", "Combat · ") + this.getBotName())
            .body(
                tr(
                    "§fStance: " + stanceLbl + "\n§7Atur gaya tempur dan modul pendukung sesuai medan.",
                    "§fStance: " + stanceLbl + "\n§7Configure combat style and support modules for your terrain."
                )
            )
            .button(tr("§ePilih Stance: ", "§eCombat Stance: ") + stanceLbl, ICON.combat)
            .button("§fSky-Rider Ghast: " + (this.elytraCombatEnabled ? "§aON" : "§cOFF"), ICON.ghast)
            .button("§fKavaleri & Darat: " + (this.adaptiveCombatEnabled ? "§aON" : "§cOFF"), ICON.shield)
            .button("§fMothership Drones: " + (this.allyDronesEnabled !== false ? "§aON" : "§cOFF"), ICON.allay)
            .button("§fBoss Air Guard: " + (this.wardenEmergencyFlight ? "§aON" : "§cOFF"), ICON.mace)
            .button("§fWater Trident: " + (this.aquaticCombatEnabled ? "§aON" : "§cOFF"), ICON.trident)
            .button("§fAnti-FF Player: " + (this.safePlayerMode ? "§aON" : "§cOFF"), ICON.star)
            .button(tr("§cAksi Khusus (Rescue / Duel)", "§cSpecial Actions (Rescue / Duel)"), ICON.war)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.openStancePickerMenu(player); break;
                case 1: this.setElytraCombatEnabled(!this.elytraCombatEnabled, player); this.openCombatMenu(player); break;
                case 2: this.setAdaptiveCombatEnabled(!this.adaptiveCombatEnabled, player); this.openCombatMenu(player); break;
                case 3: this.setAllyDronesEnabled(!(this.allyDronesEnabled !== false), player); this.openCombatMenu(player); break;
                case 4: this.setWardenEmergencyFlight(!this.wardenEmergencyFlight, player); this.openCombatMenu(player); break;
                case 5: this.setAquaticCombatEnabled(!this.aquaticCombatEnabled, player); this.openCombatMenu(player); break;
                case 6: this.setSafePlayerMode(!this.safePlayerMode, player); this.openCombatMenu(player); break;
                case 7: this.openTerminatorTargetMenu(player); break;
                case 8: this.openQuickMenu(player); break;
            }
        }).catch(() => {});
    },

    openStancePickerMenu(player) {
        if (!player?.isValid) return;
        const cur = this.combatStance || "steady";
        const mark = (k) => (cur === k ? tr(" §a(Aktif)", " §a(Active)") : "");
        const form = createAAIPMenu(tr("Pilih Stance", "Choose Stance"))
            .body(
                tr(
                    "§aPEACE§7: Tidak serang duluan, hanya bela diri.\n§bSTEADY§7: Taktis seimbang (bawaan).\n§eAGRESIF§7: Radar luas, Rage cepat, panggil Ghast dan 3 Drone.\n§cNIGHTMARE§7: Dreadnought Ghast dan 5 Drone di ruang terbuka.",
                    "§aPEACE§7: Passive, self-defense only.\n§bSTEADY§7: Balanced default tactics.\n§eAGRESIF§7: Wide radar, faster Rage, Sky-Rider Ghast and 3 Drones.\n§cNIGHTMARE§7: Dreadnought Ghast and 5 Drones in open terrain."
                )
            )
            .button("§aPEACE §7· Damai" + mark("peace"), ICON.bed)
            .button("§bSTEADY §7· Taktis" + mark("steady"), ICON.shield)
            .button("§eAGRESIF §7· Pemburu" + mark("agresif"), ICON.combat)
            .button("§cNIGHTMARE §7· Dreadnought" + mark("nightmare"), ICON.mace)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            const map = ["peace", "steady", "agresif", "nightmare"];
            if (res.selection < 4) this.setCombatStance(map[res.selection], player);
            this.openCombatMenu(player);
        }).catch(() => {});
    },

    openTasksMenu(player) {
        if (!player?.isValid) return;
        const form = createAAIPMenu(tr("Tugas · ", "Tasks · ") + this.getBotName())
            .body(
                tr(
                    "§fTugas sekarang: §e" + this.mode + "\n§7Dalam mode Follow dan Bodyguard, bot otomatis ikut bantu menebang kayu dan menambang ore saat kamu bekerja di dekatnya.",
                    "§fCurrent task: §e" + this.mode + "\n§7In Follow and Bodyguard, the bot automatically helps chop trees and mine ores when you work nearby."
                )
            )
            .button(tr("§bIkut Aku (Follow + Co-Op)", "§bFollow Me (Co-Op)"), ICON.tp)
            .button(tr("§aKawal Aku (Bodyguard + Co-Op)", "§aGuard Me (Bodyguard)"), ICON.shield)
            .button(tr("§eTebang Kayu", "§eChop Wood"), ICON.axe)
            .button(tr("§fTambang Ore...", "§fMine Ore..."), ICON.tasks)
            .button(tr("§6Berburu Makanan", "§6Hunt Food"), ICON.hunt)
            .button(tr("§aSurvival Mandiri (Free)", "§aFree Survival"), ICON.star)
            .button(tr("§7Diam di Sini (AFK)", "§7Standby Here (AFK)"), ICON.clock)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            switch (res.selection) {
                case 0: this.setMode("follow", player, 600, "all", true); break;
                case 1: this.setMode("bodyguard", player, 0, "all", true); break;
                case 2: this.setMode("logging", player, 240, "all", true); break;
                case 3: this.openOreMenu(player); break;
                case 4: this.setMode("hunt", player, 240, "all", true); break;
                case 5: this.setMode("free", player, 0, "all", true); break;
                case 6: this.teleportToPlayer(player); this.setMode("afk", player, 0, "all", true); break;
                case 7: this.openQuickMenu(player); break;
            }
        }).catch(() => {});
    },

    openAutoMenu(player) {
        if (!player?.isValid) return;
        const form = createAAIPMenu(tr("Otomatisasi", "Automation"))
            .body(
                "§fMilestone: " + (this.milestoneLoop?.active ? ("§aAktif (#" + (this.milestoneLoop.cyclesDone || 0) + ")") : "§7Mati") + "\n" +
                tr("§fSiklus Chest: ", "§fChest Loop: ") + (this.haulConfig ? ("§aAktif (#" + this.haulConfig.cyclesDone + ")") : "§7Mati") + "\n" +
                tr("§7Bot bekerja berulang dan menyetor hasilnya ke chest di Zona Aman.", "§7Bot loops work and deposits loot into Safe Zone chests.")
            )
            .button(tr("§aMilestone Rekursif", "§aAuto Milestone"), ICON.diamond)
            .button(tr("§eSiklus Tambang / Makanan", "§eResource / Food Haul Loop"), ICON.bag)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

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
        const form = createAAIPMenu(tr("Pengaturan", "Settings"))
            .body(
                "§f" + PACK_INFO.name + " §7v" + PACK_INFO.version + " (" + PACK_INFO.edition + ")\n" +
                tr("§7Perintah cepat chat: §e!inv§7, §e!bots§7, §e!all§7, §e!cari§7, §e!hud§7.", "§7Quick chat commands: §e!inv§7, §e!bots§7, §e!all§7, §e!cari§7, §e!hud§7.")
            )
            .button(tr("§dBahasa: ", "§dLanguage: ") + (lang === "en" ? "§aEnglish" : "§aIndonesia"), ICON.globe)
            .button("§bLive HUD: " + (hudOn ? "§aON" : "§cOFF"), ICON.clock)
            .button("§6Auto Loot-Keeper: " + (lkOn ? "§aON" : "§cOFF"), ICON.bag)
            .button("§fLog Chat Detail: " + (this.verboseChatEnabled ? "§aON" : "§cOFF"), ICON.chat)
            .button(isOnlineTransportAvailable() ? tr("§bPengaturan LLM & Key", "§bLLM & API Keys") : tr("§bInfo AI Lokal (Offline)", "§bLocal AI Info (Offline)"), ICON.allay)
            .button(tr("§eAmbil Item Console", "§eGet Console Item"), ICON.console)
            .button(tr("§fCetak Status ke Chat", "§fPrint Status to Chat"), ICON.torch)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection === 0) {
                this.setBotLanguage(lang === "en" ? "id" : "en", player);
                this.openSystemMenu(player);
            } else if (res.selection === 1) {
                this.toggleOperatorHud(player);
                this.openSystemMenu(player);
            } else if (res.selection === 2) {
                this.setLootKeeperEnabled(!lkOn, player);
                this.openSystemMenu(player);
            } else if (res.selection === 3) {
                this.setVerboseChatEnabled(!this.verboseChatEnabled, player);
                this.openSystemMenu(player);
            } else if (res.selection === 4) {
                this.openLLMConfigMenu(player);
            } else if (res.selection === 5) {
                ConsoleManager.giveConsoleStick(player, true);
            } else if (res.selection === 6) {
                const loc = this.bot.location;
                const hp = Math.round(this.bot.getComponent("minecraft:health")?.currentValue ?? 20);
                player.sendMessage(
                    "§b[Status] §f" + this.getBotName() + " | HP " + hp + "/20 | " + (this.combatStance || "steady").toUpperCase()
                    + " | " + this.mode + " | X:" + Math.floor(loc.x) + " Y:" + Math.floor(loc.y) + " Z:" + Math.floor(loc.z)
                    + "\n§7Tas: " + this.getInventorySummary()
                );
            } else {
                this.openQuickMenu(player);
            }
        }).catch(() => {});
    },

    openLLMConfigMenu(player) {
        if (!player?.isValid) return;
        if (!ConsoleManager.isOperator(player)) {
            player.sendMessage(tr("§c[AAIP] Hanya Operator yang dapat membuka menu ini.", "§c[AAIP] Operators only."));
            return;
        }
        if (!isOnlineTransportAvailable()) {
            const offlineForm = createAAIPMenu(tr("AI Lokal (Offline)", "Local AI (Offline)"))
                .body(
                    tr(
                        "§aAktif otomatis tanpa API key.\n\n§7Semua perintah chat, bantuan Co-Op saat Follow/Bodyguard, dan otak survival mandiri berjalan lokal.\n\n§fContoh chat:\n§eAhmad ikut aku\nAhmad mining diamond\nsemua pulang\n!inv | !cari obsidian",
                        "§aActive automatically with no API key.\n\n§7Chat commands, Follow/Bodyguard Co-Op assist, and the autonomous survival brain run locally.\n\n§fExamples:\n§eAhmad follow me\nAhmad mine diamond\nall go home\n!inv | !cari obsidian"
                    )
                )
                .button(tr("§7Kembali", "§7Back"), ICON.back);
            offlineForm.show(player).then(() => {
                if (this.isOnline()) this.openSystemMenu(player);
                else this.openQuickMenu(player);
            }).catch(() => {});
            return;
        }
        const cfg = this.bridge.loadLLMConfig();
        const form = createAAIPMenu(tr("Pengaturan LLM & Key", "LLM & API Keys"))
            .body(this.bridge.getProviderStatusLines() + "\n\n§7API key disimpan di database world.")
            .button("§fLLM Online: " + (cfg.llmEnabled ? "§aON" : "§cOFF"), ICON.allay)
            .button(tr("§bUbah Groq & Gemini Key", "§bEdit Groq & Gemini Keys"), ICON.chat)
            .button(tr("§dEndpoint OpenAI Custom", "§dCustom OpenAI Endpoint"), ICON.globe)
            .button(tr("§aTes Koneksi Sekarang", "§aTest Connection"), ICON.clock)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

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
        const hint = (k) => (k && k.length > 6 ? "Sudah terisi (kosong = tetap, CLEAR = hapus)" : "Tempel API Key...");
        const modal = new ModalFormData()
            .title("Groq & Gemini API Key")
            .textField("Groq API Key", hint(cfg.groqKey), { defaultValue: "" })
            .textField("Model Groq", "qwen/qwen3.8-27b", { defaultValue: cfg.groqModel || "qwen/qwen3.8-27b" })
            .textField("Gemini API Key 1", hint(cfg.geminiKey1), { defaultValue: "" })
            .textField("Gemini API Key 2", hint(cfg.geminiKey2), { defaultValue: "" })
            .textField("Model Gemini", "gemini-flash-lite-latest", { defaultValue: cfg.geminiModel || "gemini-flash-lite-latest" });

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
            player.sendMessage("§a[LLM] §fPengaturan disimpan. Aktif: §b" + this.bridge.getActiveProviderLabel());
            this.openLLMConfigMenu(player);
        }).catch(() => {});
    },

    openLLMCustomProviderModal(player) {
        if (!player?.isValid || !ConsoleManager.isOperator(player)) return;
        const cfg = this.bridge.loadLLMConfig();
        const modal = new ModalFormData()
            .title("Custom OpenAI Endpoint")
            .textField("Label Provider", "OpenRouter / DeepSeek / Ollama", { defaultValue: cfg.customLabel || "Custom OpenAI" })
            .textField("Endpoint URL (CLEAR untuk hapus)", "https://openrouter.ai/api/v1/chat/completions", { defaultValue: cfg.customUrl || "" })
            .textField("Model", "deepseek/deepseek-chat", { defaultValue: cfg.customModel || "" })
            .textField("API Key", cfg.customKey ? "Sudah terisi" : "Tempel API Key...", { defaultValue: "" });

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
            player.sendMessage("§a[LLM] §fCustom provider disimpan.");
            this.openLLMConfigMenu(player);
        }).catch(() => {});
    },

    openTerminatorTargetMenu(player) {
        if (!player?.isValid) return;
        const form = createAAIPMenu(tr("Aksi Khusus", "Special Actions"))
            .body(
                "§fNightmare: " + (this.destructiveModeEnabled ? "§cON" : "§7OFF")
                + " §7| §fAnti-FF: " + (this.safePlayerMode ? "§aON" : "§cOFF")
                + "\n§7Target: " + (this.terminatorTargetPlayerName ? ("§c" + this.terminatorTargetPlayerName) : "§7Tidak ada")
            );
        const actions = [];
        form.button(tr("§eHeroic Rescue (Turun dari Langit)", "§eHeroic Rescue"), ICON.ghast);
        actions.push(() => this.startHeroicRescue(player));
        form.button(tr("§cDuel 1v1 Lawan Aku", "§c1v1 Duel With Me"), ICON.combat);
        actions.push(() => this.startTerminatorKillPlayer(player.name, player, true));
        form.button(tr("§eBasmi Mob Sekitar", "§ePurge Nearby Mobs"), ICON.mace);
        actions.push(() => this.startDestructiveMobPurge(player));
        if (this.terminatorTargetPlayerName || this.destructiveModeEnabled) {
            form.button(tr("§aHentikan Duel & Kembali STEADY", "§aStop & Reset to STEADY"), ICON.shield);
            actions.push(() => this.setCombatStance("steady", player));
        }
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || p.id === this.bot?.id || p.id === player.id) continue;
                const isCr = this.isPlayerCreativeOrSpectator(p);
                form.button("§cBuru: §e" + p.name + (isCr ? " §7(Creative)" : ""), ICON.war);
                actions.push(() => this.startTerminatorKillPlayer(p.name, player, false));
            }
        } catch {}
        form.button(tr("§7Kembali", "§7Back"), ICON.back);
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
            zoneLabels.push(z.name + " (X:" + z.minX + ".." + z.maxX + " Z:" + z.minZ + ".." + z.maxZ + ")");
        }
        if (this.homeLocation) {
            zoneOpts.push("home");
            zoneLabels.push("Base Rumah (X:" + this.homeLocation.x + " Y:" + this.homeLocation.y + " Z:" + this.homeLocation.z + ")");
        }
        if (zoneOpts.length === 0) {
            player.sendMessage("§e[Milestone] §fBuat Zona Aman dulu supaya " + this.getBotName() + " tahu lokasi chest rumahmu.");
            this.openSafeZoneMenu(player);
            return;
        }
        const prog = this.getProgressionInfo();
        const curIdx = this.milestoneLoop?.zoneId ? Math.max(0, zoneOpts.indexOf(this.milestoneLoop.zoneId)) : 0;
        const modal = new ModalFormData()
            .title("Milestone Rekursif")
            .dropdown("Tahap: " + prog.stage + "\nPilih Zona / Chest Tujuan", zoneLabels, { defaultValueIndex: curIdx })
            .toggle("Hentikan Milestone (kembali ke Free)", { defaultValue: false });

        modal.show(player).then((mr) => {
            if (mr.canceled || !mr.formValues) return;
            if (mr.formValues[1]) {
                this.stopMilestoneLoop("Dimatikan dari menu.", player);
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
            tr("Steak (Masak & Setor)", "Steak (Cook & Deposit)"),
            tr("Makanan Campuran", "Mixed Food"),
            "Porkchop", "Mutton", "Chicken", "Fish"
        ];

        const zoneIds = [];
        const zoneLabels = [];
        for (let i = 0; i < this.safeZones.length; i++) {
            const z = this.safeZones[i];
            const cx = Math.floor((z.minX + z.maxX) / 2);
            const cz = Math.floor((z.minZ + z.maxZ) / 2);
            zoneIds.push(z.id);
            zoneLabels.push(z.name + " (X:" + cx + " Z:" + cz + ")");
        }
        if (this.homeLocation) {
            zoneIds.push("home");
            zoneLabels.push(tr("Base Rumah", "Home Base") + " (X:" + this.homeLocation.x + " Z:" + this.homeLocation.z + ")");
        }
        zoneIds.push("manual");
        zoneLabels.push(tr("Koordinat Manual", "Manual Coordinates"));

        const modal = new ModalFormData()
            .title(tr("Siklus Tambang & Chest", "Resource Haul Loop"))
            .dropdown(tr("Target Resource", "Target Resource"), resLabels, { defaultValueIndex: 0 })
            .dropdown(tr("Zona Chest Tujuan", "Destination Zone"), zoneLabels, { defaultValueIndex: 0 })
            .textField(tr("Koordinat Manual", "Manual Coordinates"), "120 64 -80", { defaultValue: defCoord })
            .textField(tr("Target per Siklus (opsional)", "Target per Cycle (optional)"), "1 stack / 20", { defaultValue: "" })
            .toggle(tr("Hentikan Siklus Aktif", "Stop Active Loop"), { defaultValue: false });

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

    // =========================================================================
    // ZONA AMAN & TRAVEL 1-KLIK (TERSINKRON KE SEMUA BOT!)
    // =========================================================================
    openSafeZoneMenu(player) {
        if (!player?.isValid) return;
        // Pastikan zona sinkron dengan bot utama sebelum tampil
        const primary = this.fleet?.getPrimaryBot?.();
        if (primary && primary.botId !== this.botId && primary.safeZones?.length > this.safeZones.length) {
            this.fleet.syncSharedZonesFrom(primary);
        }

        const p1 = this.pendingZonePos1.get(player.id);
        const l = player.location;
        const form = createAAIPMenu(tr("Zona & Terbang", "Zones & Travel"))
            .body(
                tr(
                    "§7Semua zona tersinkron otomatis ke seluruh bot. Klik zona di bawah untuk langsung terbang (bot otomatis menjemputmu jika jauh).\n§7Posisimu: §bX:" + Math.floor(l.x) + " Z:" + Math.floor(l.z) + (p1 ? (" §7| Pos 1: §aX:" + p1.x + " Z:" + p1.z) : ""),
                    "§7Zones sync automatically across all bots. Tap any zone below to fly there right away (the bot picks you up if far).\n§7Position: §bX:" + Math.floor(l.x) + " Z:" + Math.floor(l.z) + (p1 ? (" §7| Pos 1: §aX:" + p1.x + " Z:" + p1.z) : "")
                )
            );

        const actions = [];
        for (const z of this.safeZones) {
            const cx = Math.floor((z.minX + z.maxX) / 2);
            const cz = Math.floor((z.minZ + z.maxZ) / 2);
            const distP = Math.round(Math.hypot(l.x - cx, l.z - cz));
            form.button("§d" + z.name + " §7· " + distP + "m", ICON.ghast);
            actions.push(() => this.openZoneActionMenu(player, z));
        }

        form.button(tr("§aSimpan Zona di Sini (Cepat)", "§aSave Zone Here (Quick)"), ICON.add);
        actions.push(() => {
            const modal = new ModalFormData()
                .title(tr("Simpan Zona Cepat", "Quick Save Zone"))
                .textField(tr("Nama Zona", "Zone Name"), "Rumah Utama", { defaultValue: "Rumah " + (this.safeZones.length + 1) })
                .textField(tr("Radius (5 - 200 blok)", "Radius (5 - 200 blocks)"), "25", { defaultValue: "25" });
            modal.show(player).then((mr) => {
                if (mr.canceled) return;
                const nm = String(mr.formValues?.[0] || "").trim();
                const rad = parseInt(String(mr.formValues?.[1] || "25"), 10) || 25;
                this.addRadiusSafeZone(player, rad, nm);
            }).catch(() => {});
        });

        form.button(p1 ? tr("§bTandai Pojok 2 & Simpan", "§bSet Corner 2 & Save") : tr("§eTandai Pojok 1 (Kotak)", "§eSet Corner 1 (Box)"), ICON.zone);
        actions.push(() => {
            if (!p1) {
                this.setZonePos1(player);
                this.openSafeZoneMenu(player);
            } else {
                const modal = new ModalFormData()
                    .title(tr("Simpan Zona Kotak", "Save Box Zone"))
                    .textField(tr("Nama Zona", "Zone Name"), "Rumah Utama", { defaultValue: "Rumah " + (this.safeZones.length + 1) });
                modal.show(player).then((mr) => {
                    if (mr.canceled) return;
                    this.setZonePos2(player, String(mr.formValues?.[0] || "").trim());
                }).catch(() => this.setZonePos2(player, ""));
            }
        });

        form.button(tr("§fProteksi Rumah", "§fHouse Protection"), ICON.shield);
        actions.push(() => this.openZoneProtectionMenu(player));

        form.button(tr("§7Kembali", "§7Back"), ICON.back);
        actions.push(() => this.openQuickMenu(player));

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            const fn = actions[res.selection];
            if (fn) fn();
        }).catch(() => {});
    },

    openZoneActionMenu(player, zone) {
        if (!player?.isValid || !zone) return;
        const cx = Math.floor((zone.minX + zone.maxX) / 2);
        const cz = Math.floor((zone.minZ + zone.maxZ) / 2);
        const distP = Math.round(Math.hypot(player.location.x - cx, player.location.z - cz));
        const form = createAAIPMenu(zone.name)
            .body(
                "§fKoordinat: §bX:" + cx + " Z:" + cz + " §7(~" + distP + " blok)\n" +
                tr(
                    "§7Pilih cara berangkat. Jika bot sedang jauh, bot otomatis mendekat dulu lalu memanggil Happy Ghast.",
                    "§7Choose how to travel. If the bot is far away, it comes to you first and summons a Happy Ghast."
                )
            )
            .button(tr("§dTerbang Bareng (" + this.getBotName() + ")", "§dFly Together (" + this.getBotName() + ")"), ICON.ghast)
            .button(tr("§bSemua Bot Terbang ke Sini", "§bAll Bots Travel Here"), ICON.tpAll)
            .button(tr("§aTP Instan Semua Bot", "§aInstant TP All Bots"), ICON.tp)
            .button(tr("§cHapus Zona Ini", "§cDelete This Zone"), ICON.remove)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection === 0) {
                this.startGotoSafeZone(zone, player, true);
            } else if (res.selection === 1) {
                this.fleet?.sendAllBotsToSafeZone?.(zone, player, false);
            } else if (res.selection === 2) {
                this.fleet?.sendAllBotsToSafeZone?.(zone, player, true);
            } else if (res.selection === 3) {
                const idx = this.safeZones.findIndex((z) => z.id === zone.id);
                if (idx >= 0) {
                    this.safeZones.splice(idx, 1);
                    this.saveSafeZones();
                    world.sendMessage("§e[Zona] §fZona §c" + zone.name + " §fdihapus dari semua bot.");
                }
                this.openSafeZoneMenu(player);
            } else {
                this.openSafeZoneMenu(player);
            }
        }).catch(() => {});
    },

    openZoneProtectionMenu(player) {
        if (!player?.isValid) return;
        const form = createAAIPMenu(tr("Proteksi Rumah", "House Protection"))
            .body(tr("§7Pengaturan ini berlaku bersama untuk semua bot di dunia.", "§7These protections sync across every bot in this world."))
            .button("§fAnti-Hancur Blok: " + (this.noBreakMode ? "§aON" : "§cOFF"), ICON.shield)
            .button("§fPerisai Ledakan Zona: " + (this.creeperZoneShield ? "§aON" : "§cOFF"), ICON.star)
            .button("§fAuto-Heal Kawah: " + (this.creeperAutoRepair ? "§aON" : "§cOFF"), ICON.torch)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection === 0) {
                this.setNoBreakMode(!this.noBreakMode, player);
                this.openZoneProtectionMenu(player);
            } else if (res.selection === 1) {
                this.creeperZoneShield = !this.creeperZoneShield;
                this.saveSafeZones();
                world.sendMessage("§a[Zona] §fPerisai Ledakan: " + (this.creeperZoneShield ? "§aON" : "§cOFF"));
                this.openZoneProtectionMenu(player);
            } else if (res.selection === 2) {
                this.creeperAutoRepair = !this.creeperAutoRepair;
                this.saveSafeZones();
                world.sendMessage("§a[Zona] §fAuto-Heal Kawah: " + (this.creeperAutoRepair ? "§aON" : "§cOFF"));
                this.openZoneProtectionMenu(player);
            } else {
                this.openSafeZoneMenu(player);
            }
        }).catch(() => {});
    },

    openGotoSafeZoneMenu(player) {
        this.openSafeZoneMenu(player);
    },

    openDeleteSafeZoneMenu(player) {
        if (!player?.isValid) return;
        if (this.safeZones.length === 0) {
            player.sendMessage("§7[Zona] Belum ada zona tersimpan.");
            return;
        }
        const form = createAAIPMenu(tr("Hapus Zona", "Delete Zone"))
            .body(tr("§7Pilih zona yang ingin dihapus dari semua bot.", "§7Select a zone to remove from all bots."));
        for (const z of this.safeZones) {
            form.button("§c" + z.name + " §7(X:" + z.minX + ".." + z.maxX + ")", ICON.remove);
        }
        form.button(tr("§7Kembali", "§7Back"), ICON.back);
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection >= this.safeZones.length) {
                this.openSafeZoneMenu(player);
                return;
            }
            const removed = this.safeZones.splice(res.selection, 1)[0];
            if (removed) {
                this.saveSafeZones();
                world.sendMessage("§e[Zona] §fZona §c" + removed.name + " §fdihapus.");
            }
        }).catch(() => {});
    },

    openOreMenu(player) {
        const ores = [
            { label: "§7Batu (Cobble)", mode: "mining_stone", icon: ICON.stone },
            { label: "§7Coal", mode: "mining_coal", icon: ICON.coal },
            { label: "§fIron §7(Y:16)", mode: "mining_iron", icon: ICON.iron },
            { label: "§6Copper", mode: "mining_copper", icon: ICON.copper },
            { label: "§bLapis §7(Y:0)", mode: "mining_lapis", icon: ICON.lapis },
            { label: "§eGold §7(Y:-16)", mode: "mining_gold", icon: ICON.gold },
            { label: "§cRedstone §7(Y:-54)", mode: "mining_redstone", icon: ICON.redstone },
            { label: "§bDiamond §7(Y:-54)", mode: "mining_diamond", icon: ICON.diamond },
            { label: "§aEmerald", mode: "mining_emerald", icon: ICON.emerald }
        ];
        const form = createAAIPMenu(tr("Pilih Ore", "Pick Ore"))
            .body(tr("§7Pilih target tambang untuk " + this.getBotName() + ".", "§7Select an ore target for " + this.getBotName() + "."));
        for (const o of ores) form.button(o.label, o.icon);
        form.button(tr("§7Kembali", "§7Back"), ICON.back);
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
    // ARMADA MULTI-BOT & RENAME
    // =========================================================================
    openMultiBotMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const all = this.fleet.getAllBots();
        const form = createAAIPMenu(tr("Armada Bot", "Bot Fleet"))
            .body(
                "§fBot terpilih: §d" + this.getBotName() + " §7(" + this.botId + ")\n" +
                "§fFraksi: " + WarManager.getTeamBadge(WarManager.getBotTeam(this.botId)) + " §7| §a" + this.fleet.getOnlineBots().length + "/" + all.length + " aktif\n" +
                tr("§7Jongkok + klik kanan ke bot mana saja untuk membuka menunya langsung.", "§7Sneak + right click any bot directly to open its menu.")
            )
            .button(tr("§aTambah Bot Baru", "§aAdd New Bot"), ICON.add)
            .button(tr("§bGanti Nama " + this.getBotName(), "§bRename " + this.getBotName()), ICON.bots)
            .button(tr("§ePilih Bot (" + all.length + ")", "§eSwitch Bot (" + all.length + ")"), ICON.console)
            .button(tr("§dKontrol Semua Bot", "§dControl All Bots"), ICON.tpAll)
            .button(tr("§cHapus Bot Tambahan", "§cDelete Extra Bot"), ICON.remove)
            .button(tr("§fDaftar Bot ke Chat", "§fPrint Bot List"), ICON.chat)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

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
            .title(tr("Tambah Bot Baru", "Add New Bot"))
            .textField(tr("Nama Bot", "Bot Name"), "Budi Ksatria", { defaultValue: "" })
            .dropdown(tr("Fraksi (0-10)", "Faction (0-10)"), teamChoices, { defaultValueIndex: 0 })
            .dropdown(tr("Stance Awal", "Initial Stance"), ["STEADY", "AGRESIF", "NIGHTMARE", "PEACE"], { defaultValueIndex: 0 });
        modal.show(player).then((res) => {
            if (res.canceled || !res.formValues) return;
            const nm = String(res.formValues[0] || "").trim();
            const team = Number(res.formValues[1]) || 0;
            const stance = stances[Number(res.formValues[2]) || 0] || "steady";
            if (!nm) {
                player.sendMessage("§c[Multi-Bot] Nama bot tidak boleh kosong.");
                return;
            }
            const created = this.fleet.createBot(nm, { team, stance }, player);
            if (created) created.openQuickMenu(player);
        }).catch(() => {});
    },

    openRenameBotModal(player) {
        if (!player?.isValid || !this.fleet) return;
        const modal = new ModalFormData()
            .title(tr("Ganti Nama", "Rename Bot"))
            .textField(tr("Nama baru untuk " + this.getBotName(), "New name for " + this.getBotName()), "...", { defaultValue: this.getBotName() });
        modal.show(player).then((res) => {
            if (res.canceled || !res.formValues) return;
            const nextName = String(res.formValues[0] || "").trim();
            if (nextName) this.fleet.renameBot(this.botId, nextName, player);
        }).catch(() => {});
    },

    openSwitchBotMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const all = this.fleet.getAllBots();
        const form = createAAIPMenu(tr("Pilih Bot", "Switch Bot"))
            .body(tr("§7Pilih bot yang ingin kamu kendalikan lewat Console.", "§7Pick which bot to control with your Console."));
        for (const b of all) {
            const st = b.isOnline() ? "§aON" : "§cOFF";
            const badge = WarManager.getTeamBadge(WarManager.getBotTeam(b.botId));
            form.button("§d" + b.getBotName() + " §7[" + st + "§7] " + badge, b.isOnline() ? ICON.console : ICON.remove);
        }
        form.button(tr("§7Kembali", "§7Back"), ICON.back);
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
            player.sendMessage("§7[Multi-Bot] Belum ada bot tambahan untuk dihapus.");
            return;
        }
        const form = createAAIPMenu(tr("Hapus Bot", "Delete Bot"))
            .body(tr("§cPilih bot yang ingin dihapus permanen.", "§cPick a secondary bot to delete permanently."));
        for (const b of deletable) form.button("§c" + b.getBotName() + " §7(" + b.botId + ")", ICON.remove);
        form.button(tr("§7Kembali", "§7Back"), ICON.back);
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection >= deletable.length) { this.openMultiBotMenu(player); return; }
            const chosen = deletable[res.selection];
            if (chosen) this.fleet.deleteBot(chosen.botId, player);
        }).catch(() => {});
    },

    // =========================================================================
    // FRAKSI 1-10, DUEL BOT & TEAM WAR
    // =========================================================================
    openFactionWarMenu(player) {
        if (!player?.isValid || !this.fleet) return;
        const myTeam = WarManager.getPlayerTeam(player.name);
        const botTeam = WarManager.getBotTeam(this.botId);
        const warState = WarManager.warActive ? "§cPerang Aktif" : (WarManager.activeDuel ? "§eDuel Aktif" : "§aDamai");
        const form = createAAIPMenu(tr("Fraksi & War", "Factions & War"))
            .body(
                "§fStatus: " + warState + "\n" +
                "§7Fraksimu: " + WarManager.getTeamBadge(myTeam) + "\n" +
                "§7" + this.getBotName() + ": " + WarManager.getTeamBadge(botTeam)
            )
            .button(tr("§eAtur Fraksi " + this.getBotName(), "§eSet " + this.getBotName() + " Faction"), ICON.bots)
            .button(tr("§aAtur Fraksi Kamu", "§aSet Your Faction"), ICON.shield)
            .button(tr("§bUbah Nama Fraksi", "§bRename Faction"), ICON.chat)
            .button(WarManager.activeDuel ? tr("§cHentikan Duel 1v1", "§cStop 1v1 Duel") : tr("§6Duel Bot 1v1", "§6Start Bot 1v1 Duel"), ICON.combat)
            .button(WarManager.warActive ? tr("§cHentikan Team War", "§cStop Team War") : tr("§cMulai Team War", "§cStart Team War"), ICON.war)
            .button(tr("§fLihat Daftar Fraksi", "§fView Faction Roster"), ICON.globe)
            .button(tr("§7Kembali", "§7Back"), ICON.back);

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
        const form = createAAIPMenu(tr("Pilih Fraksi", "Pick Faction"))
            .body("§7Pilih fraksi untuk §e" + (kind === "bot" ? this.getBotName() : targetKey) + "§7.");
        for (let t = 0; t <= 10; t++) {
            form.button(WarManager.getTeamBadge(t), t === 0 ? ICON.bed : ICON.war);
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
            .title(tr("Ubah Nama Fraksi", "Rename Faction"))
            .dropdown(tr("Pilih Fraksi (1-10)", "Select Faction (1-10)"), opts, { defaultValueIndex: 0 })
            .textField(tr("Nama Baru", "New Name"), "Kerajaan Api", { defaultValue: "" });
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
            player.sendMessage("§c[Duel] Minimal perlu 2 bot aktif. Tambah bot dulu di menu Armada Bot.");
            return;
        }
        const names = online.map((b) => b.getBotName() + " (" + (b.combatStance || "steady").toUpperCase() + ")");
        const modal = new ModalFormData()
            .title(tr("Duel Bot 1v1", "Bot 1v1 Duel"))
            .dropdown("Petarung 1", names, { defaultValueIndex: 0 })
            .dropdown("Petarung 2", names, { defaultValueIndex: Math.min(1, names.length - 1) });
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
            .title(tr("Mulai Team War", "Start Team War"))
            .textField(tr("Target Kill Kemenangan (0 = bebas)", "Kill Goal (0 = unlimited)"), "10", { defaultValue: "10" })
            .toggle(tr("Lindungi Blok Arena saat War", "Protect Arena Blocks During War"), { defaultValue: true });
        modal.show(player).then((res) => {
            if (res.canceled || !res.formValues) return;
            const goal = parseInt(String(res.formValues[0] || "10"), 10);
            const noBreak = !!res.formValues[1];
            WarManager.startTeamWar(Number.isFinite(goal) ? goal : 10, noBreak, player);
        }).catch(() => {});
    }
};
