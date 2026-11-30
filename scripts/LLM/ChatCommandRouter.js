/**
 * Chat command (!) and server scriptevent router.
 * Keeps command parsing separate from LLM provider management and chat prompts.
 */

import { world } from "@minecraft/server";
import ConsoleManager from "LLM/ConsoleManager";
import RealBotManager from "LLM/RealBotManager";
import WarManager from "LLM/WarManager";
import { setLang } from "LLM/bot/Lang";

function requireOperator(player) {
    if (ConsoleManager.isOperator(player)) return true;
    player.sendMessage("§c[AAIP] Khusus Operator.");
    return false;
}

export function handleScriptEvent(ev, bridge) {
    try {
        if (ev.id === "llm:chat") {
            const payload = JSON.parse(ev.message || "{}");
            bridge.handleIncomingChatEvent(payload.player, payload.msg);
            return;
        }
        if (ev.id === "llm:setkey") {
            const raw = String(ev.message || "").trim();
            const sp = raw.indexOf(" ");
            if (sp > 0) {
                const field = raw.slice(0, sp).trim().toLowerCase();
                const val = raw.slice(sp + 1).trim();
                bridge.setLLMConfigField(field, val);
            }
            return;
        }
        if (ev.id === "llm:lang") {
            const next = setLang(ev.message);
            console.warn("[LLMConfig] Language set to: " + next.toUpperCase());
            return;
        }
        if (ev.id === "llm:mode") {
            const parts = String(ev.message || "").trim().split(":");
            const act = parts[0] || "free";
            const flt = parts.slice(1).join(":") || "all";
            const primary = RealBotManager.getPrimaryBot();
            RealBotManager.setMode(act, null, 240, flt, false);
            console.warn("[LLMMode] Set " + (primary?.getBotName() || "Bot") + " mode=" + act + " filter=" + flt);
            return;
        }
        if (ev.id === "llm:resync") {
            const primary = RealBotManager.getPrimaryBot();
            RealBotManager.refreshBotVisualInPlace(null, null, null, "console_resync");
            console.warn("[LLMResync] Triggered visual resync & orphan cleanup for " + (primary?.getBotName() || "Bot") + ".");
            return;
        }
        if (ev.id === "llm:failsafe") {
            console.warn("[LLMFailsafe] " + RealBotManager.getFailsafeStatusSummary());
            return;
        }
        if (ev.id === "llm:memory") {
            console.warn("[LLMMemory] " + RealBotManager.getSpatialMemorySummary(10));
            return;
        }
        if (ev.id === "llm:find") {
            const q = String(ev.message || "").trim();
            if (q) {
                RealBotManager.startDynamicItemFind(q, null, 360);
                console.warn("[LLMFind] Started dynamic item find: " + q);
            }
            return;
        }
        if (ev.id === "llm:bots") {
            console.warn("[LLMBots]\n" + RealBotManager.formatBotsListReport());
            return;
        }
        if (ev.id === "llm:addbot") {
            const [nm, tm] = String(ev.message || "").split(":");
            if (nm && nm.trim()) RealBotManager.createBot(nm.trim(), { team: Number(tm) || 0 }, null);
            return;
        }
        if (ev.id === "llm:delbot") {
            const bid = String(ev.message || "").trim();
            if (bid) RealBotManager.deleteBot(bid, null);
            return;
        }
        if (ev.id === "llm:rename") {
            const [bid, nn] = String(ev.message || "").split(":");
            if (bid && nn) RealBotManager.renameBot(bid.trim(), nn.trim(), null);
            return;
        }
        if (ev.id === "llm:war") {
            const act = String(ev.message || "status").trim().toLowerCase();
            if (act === "start") WarManager.startTeamWar(10, true, null);
            else if (act === "stop") WarManager.stopTeamWar("Dihentikan via console");
            else console.warn("[LLMWar]\n" + WarManager.formatTeamsChatReport());
            return;
        }
        if (ev.id === "llm:status") {
            const primary = RealBotManager.getPrimaryBot();
            const label = primary?.getBotName() || "Bot";
            const onlineCount = RealBotManager.getOnlineBots().length;
            if (!RealBotManager.isOnline()) {
                console.warn("[LLMStatus] " + label + "=OFFLINE | BotsOnline=" + onlineCount + " | LLM=" + bridge.getActiveProviderLabel());
                return;
            }
            const b = RealBotManager.bot;
            const loc = b.location;
            const hp = Math.round(b.getComponent("minecraft:health")?.currentValue ?? 20);
            if (String(ev.message || "").trim() === "perc") {
                console.warn("[LLMPerception] " + RealBotManager.getEnvironmentPerception());
            } else {
                console.warn(
                    "[LLMStatus] " + label + "=ONLINE mode=" + RealBotManager.mode +
                    " HP=" + hp + "/20 pos=X:" + Math.floor(loc.x) + ",Y:" + Math.floor(loc.y) + ",Z:" + Math.floor(loc.z) +
                    " act=" + RealBotManager.lastActionLabel +
                    " inv=[" + RealBotManager.getInventorySummary() + "] | BotsOnline=" + onlineCount +
                    " | LLM=" + bridge.getActiveProviderLabel()
                );
            }
        }
    } catch (err) {
        console.error("[ChatCommandRouter] scriptEvent error:", err);
    }
}

/**
 * Handles explicit bang commands (!consoleAAIP, !cari, !all, !duelbot, etc.).
 * Returns true if the message was consumed as a command.
 */
export function tryHandleBangCommand(player, cleanMsg, lower, validActions) {
    if (lower === "!consoleaaip") {
        ConsoleManager.handleConsoleCommand(player);
        return true;
    }
    if (lower === "!fixahmad") {
        if (!requireOperator(player)) return true;
        RealBotManager.refreshBotVisualInPlace(null, null, player, "chat_fix");
        return true;
    }
    if (lower === "!failsafe") {
        player.sendMessage("§b[AAIP Failsafe] §f" + RealBotManager.getFailsafeStatusSummary());
        return true;
    }
    if (lower === "!memory" || lower === "!memori") {
        player.sendMessage(RealBotManager.formatSpatialMemoryChatReport());
        return true;
    }
    if (lower.startsWith("!cari ")) {
        const q = cleanMsg.slice(6).trim();
        if (q && RealBotManager.isOnline()) {
            RealBotManager.startDynamicItemFind(q, player, 360);
        } else {
            player.sendMessage("§e[AAIP] Contoh: !cari raw_iron 16 | !cari obsidian | !cari ender_pearl");
        }
        return true;
    }
    if (lower.startsWith("!ingat ")) {
        const nm = cleanMsg.slice(7).trim();
        if (nm && RealBotManager.isOnline()) {
            RealBotManager.rememberCustomPoi(nm, player.dimension?.id || "minecraft:overworld", player.location, player);
        } else {
            player.sendMessage("§e[AAIP] Contoh: !ingat ladang_wheat");
        }
        return true;
    }
    if (lower.startsWith("!lupa ")) {
        const nm = cleanMsg.slice(6).trim();
        if (nm && RealBotManager.isOnline()) {
            RealBotManager.forgetMemoryByName(nm, player);
        }
        return true;
    }
    if (lower.startsWith("!pergi ")) {
        const nm = cleanMsg.slice(7).trim();
        if (nm && RealBotManager.isOnline()) {
            RealBotManager.goToNamedMemory(nm, player);
        }
        return true;
    }
    if (lower === "!amankan" || lower === "!lootkeeper") {
        if (RealBotManager.isOnline()) {
            RealBotManager.startPlayerLootKeeper(player.name, null, null, null);
        }
        return true;
    }
    if (lower === "!hud") {
        RealBotManager.toggleOperatorHud(player);
        return true;
    }
    if (lower === "!bots") {
        player.sendMessage(RealBotManager.formatBotsListReport());
        return true;
    }
    if (lower === "!inv" || lower === "!tas" || lower.startsWith("!inv ") || lower.startsWith("!tas ")) {
        const q = cleanMsg.slice(4).trim();
        const target = q ? RealBotManager.getBotByName(q) : RealBotManager.getBotForPlayer(player);
        if (!target || !target.isOnline()) {
            player.sendMessage("§e[Tas Bot] Bot tidak ditemukan atau sedang offline.");
            return true;
        }
        target.openBotInventoryGrid(player);
        return true;
    }
    if (lower === "!tpall" || lower.startsWith("!tpall ")) {
        if (!requireOperator(player)) return true;
        const q = cleanMsg.slice(6).trim();
        let destEnt = player;
        if (q) {
            const targetP = world.getAllPlayers().find((p) => p?.isValid && p.name.toLowerCase().includes(q.toLowerCase()));
            if (targetP) destEnt = targetP;
        }
        RealBotManager.teleportAllBotsTo(destEnt, player);
        return true;
    }
    if (lower.startsWith("!all ")) {
        if (!requireOperator(player)) return true;
        const arg = cleanMsg.slice(5).trim().toLowerCase();
        if (arg === "peace" || arg === "steady" || arg === "agresif" || arg === "nightmare") {
            RealBotManager.setAllBotsStance(arg, player);
        } else if (arg === "tp" || arg === "come" || arg === "sini") {
            RealBotManager.teleportAllBotsTo(player, player);
        } else if (arg === "spawn") {
            RealBotManager.spawnAllOfflineBotsAt(player, player);
        } else if (arg === "despawn") {
            RealBotManager.despawnAllBots(player);
        } else if (validActions.has(arg)) {
            RealBotManager.setAllBotsMode(arg, player, 240, "all");
        } else {
            player.sendMessage("§e[Semua Bot] Contoh: !all agresif | !all nightmare | !all follow | !all bodyguard | !all free | !all tp");
        }
        return true;
    }
    if (lower.startsWith("!rename ")) {
        if (!requireOperator(player)) return true;
        const newName = cleanMsg.slice(8).trim();
        const targetB = RealBotManager.getBotForPlayer(player);
        RealBotManager.renameBot(targetB, newName, player);
        return true;
    }
    if (lower.startsWith("!addbot ")) {
        if (!requireOperator(player)) return true;
        const parts = cleanMsg.slice(8).trim().split(/\s+/);
        let team = 0;
        if (parts.length >= 2 && /^\d{1,2}$/.test(parts[parts.length - 1])) {
            team = parseInt(parts.pop(), 10) || 0;
        }
        RealBotManager.createBot(parts.join(" "), { team }, player);
        return true;
    }
    if (lower.startsWith("!delbot ")) {
        if (!requireOperator(player)) return true;
        RealBotManager.deleteBot(cleanMsg.slice(8).trim(), player);
        return true;
    }
    if (lower === "!teams") {
        player.sendMessage(WarManager.formatTeamsChatReport());
        return true;
    }
    if (lower.startsWith("!teamname ")) {
        if (!requireOperator(player)) return true;
        const m = cleanMsg.slice(10).trim().match(/^(\d{1,2})\s+(.+)$/);
        if (m) WarManager.setTeamName(Number(m[1]), m[2], player);
        else player.sendMessage("§e[Fraksi] Contoh: !teamname 1 Kerajaan Api");
        return true;
    }
    if (lower.startsWith("!team ")) {
        const parts = cleanMsg.slice(6).trim().split(/\s+/);
        if (parts.length === 1 && /^\d{1,2}$/.test(parts[0])) {
            WarManager.setPlayerTeam(player.name, Number(parts[0]), player);
            return true;
        }
        if (parts.length >= 2 && /^\d{1,2}$/.test(parts[parts.length - 1])) {
            const tNum = Number(parts.pop());
            const who = parts.join(" ");
            const b = RealBotManager.getBotByName(who);
            if (b) WarManager.setBotTeam(b.botId, tNum, player);
            else WarManager.setPlayerTeam(who, tNum, player);
            return true;
        }
        player.sendMessage("§e[Fraksi] Contoh: !team 1 | !team Ahmad 2 | !team Budi 3");
        return true;
    }
    if (lower.startsWith("!duelbot ")) {
        if (!requireOperator(player)) return true;
        const rawD = cleanMsg.slice(9).trim();
        const splitVs = rawD.split(/\s+vs\s+/i);
        const parts = splitVs.length >= 2 ? splitVs : rawD.split(/\s+/);
        const bA = RealBotManager.getBotByName(parts[0]);
        const bB = RealBotManager.getBotByName(parts.slice(1).join(" "));
        WarManager.startBotDuel(bA, bB, player);
        return true;
    }
    if (lower === "!stopduelbot") {
        WarManager.stopBotDuel("Dihentikan oleh " + player.name);
        return true;
    }
    if (lower === "!startwar" || lower.startsWith("!startwar ")) {
        if (!requireOperator(player)) return true;
        const arg = parseInt(cleanMsg.slice(9).trim(), 10);
        WarManager.startTeamWar(Number.isFinite(arg) ? arg : 10, true, player);
        return true;
    }
    if (lower === "!stopwar") {
        if (!requireOperator(player)) return true;
        WarManager.stopTeamWar("Dihentikan oleh " + player.name);
        return true;
    }
    return false;
}
