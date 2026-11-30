import { system, TicksPerSecond, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { STORAGE_KEYS } from "Config";
import V3 from "Helpers/Vectors/V3";
import AutonomousBrain from "LLM/AutonomousBrain";
import { handleScriptEvent, tryHandleBangCommand } from "LLM/ChatCommandRouter";
import { isOnlineTransportAvailable, parseOfflineIntent, requestProviderCompletion } from "LLM/LLMTransport";
import LivingSMP from "LLM/LivingSMP";
import QoLManager from "LLM/QoLManager";
import RealBotManager from "LLM/RealBotManager";
import WarManager from "LLM/WarManager";
import { getLang, tr } from "LLM/bot/Lang";

const LLM_CONFIG_PROP = STORAGE_KEYS.llmConfig;

const DEFAULT_LLM_CONFIG = {
    llmEnabled: true,
    groqKey: "",
    groqUrl: "https://api.groq.com/openai/v1/chat/completions",
    groqModel: "qwen/qwen3.8-27b",
    geminiKey1: "",
    geminiKey2: "",
    geminiModel: "gemini-flash-lite-latest",
    geminiFallbackModel: "gemini-3.5-flash-lite",
    customLabel: "Custom OpenAI",
    customUrl: "",
    customKey: "",
    customModel: ""
};

const VALID_ACTIONS = new Set([
    "chat", "follow", "come", "logging", "replant",
    "mining_stone", "mining_coal", "mining_copper",
    "mining_iron", "mining_gold", "mining_diamond",
    "mining_redstone", "mining_lapis", "mining_emerald",
    "hunt", "home", "free", "drop_loot", "afk",
    "craft", "equip_offhand", "build_shelter", "build_tower", "build_portal", "find_structure", "find_item", "remember_poi", "keep_player_loot", "goto",
    "store_chest", "fetch_chest", "smelt_base", "surface", "bodyguard", "guard_base", "farm",
    "haul_loop", "stop_haul", "milestone_loop", "stop_milestone",
    "zone_pos1", "zone_pos2", "zone_radius", "chest_only", "no_break_off",
    "drop_junk", "recover_loot", "set_home", "go_home"
]);

const ACTION_LABELS = {
    follow: "Ikut Aku & Co-op",
    bodyguard: "Kawal Bodyguard",
    guard_base: "Jaga Base",
    farm: "Panen & Ternak",
    surface: "Naik ke Permukaan",
    fetch_chest: "Ambil dari Chest",
    smelt_base: "Smelt di Furnace",
    come: "Teleport ke Sini",
    logging: "Tebang Kayu",
    mining_stone: "Mining Batu",
    mining_coal: "Mining Coal",
    mining_copper: "Mining Copper",
    mining_iron: "Mining Iron",
    mining_gold: "Mining Gold",
    mining_diamond: "Mining Diamond",
    mining_redstone: "Mining Redstone",
    mining_lapis: "Mining Lapis",
    mining_emerald: "Mining Emerald",
    hunt: "Berburu Hewan",
    find_item: "Cari Item Dinamis",
    home: "Pulang ke Base",
    free: "Survival Otomatis Bebas",
    drop_loot: "Serahkan Hasil Tambang/Kayu",
    afk: "AFK Farm / Load Chunk"
};

const KEEP_GEAR_KEYWORDS = [
    "_sword", "_pickaxe", "_axe", "_shovel", "_hoe",
    "_helmet", "_chestplate", "_leggings", "_boots",
    "shield", "bow", "crossbow", "arrow", "admin_tool"
];

class LLMBridge {
    static init() {
        if (this.initialized) return;
        this.initialized = true;
        this.busyEntities = new Set();
        this.providerCooldownUntil = new Map();
        this.recentChatHandled = new Map();
        this.llmConfig = this.loadLLMConfig();
        const initProviders = this.getConfiguredProviders();
        this.activeProviderLabel = !isOnlineTransportAvailable()
            ? "Offline (Beta APIs Local)"
            : (initProviders.length > 0 ? initProviders[0].label : "Offline (API Key kosong)");

        QoLManager.init();
        LivingSMP.init(this);
        AutonomousBrain.init(this);
        RealBotManager.init(this);

        system.afterEvents.scriptEventReceive.subscribe((ev) => {
            handleScriptEvent(ev, this);
        });

        // Tangkap chat pemain langsung (wajib untuk Singleplayer / LAN Beta APIs dan juga bekerja di BDS)
        if (world.beforeEvents?.chatSend) {
            world.beforeEvents.chatSend.subscribe((ev) => {
                try {
                    const sender = ev.sender;
                    if (!sender?.isValid) return;
                    if (RealBotManager.isBotEntity(sender) || RealBotManager.isBotPlayerName(sender.name)) return;
                    const rawMsg = String(ev.message || "").trim();
                    if (!rawMsg) return;
                    const low = rawMsg.toLowerCase();
                    // !consoleAAIP sudah ditangani secara khusus oleh ConsoleManager
                    if (low === "!consoleaaip") return;
                    if (rawMsg.startsWith("!")) {
                        ev.cancel = true;
                    }
                    const senderName = sender.name;
                    system.run(() => {
                        this.handleIncomingChatEvent(senderName, rawMsg);
                    });
                } catch (err) {
                    console.warn("[LLMBridge] chatSend hook warn:", err?.message || err);
                }
            });
        }
        console.warn("[LLMBridge] Ready (Dynamic API Config | Active=" + this.activeProviderLabel + ")");
    }

    static loadLLMConfig() {
        const cfg = { ...DEFAULT_LLM_CONFIG };
        try {
            const raw = world.getDynamicProperty(LLM_CONFIG_PROP);
            if (typeof raw === "string" && raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object") {
                    for (const k of Object.keys(DEFAULT_LLM_CONFIG)) {
                        if (parsed[k] !== undefined) cfg[k] = parsed[k];
                    }
                }
            }
        } catch {}
        return cfg;
    }

    static saveLLMConfig(nextCfg) {
        const merged = { ...DEFAULT_LLM_CONFIG, ...(this.llmConfig || {}), ...(nextCfg || {}) };
        this.llmConfig = merged;
        try {
            world.setDynamicProperty(LLM_CONFIG_PROP, JSON.stringify(merged));
        } catch (err) {
            console.warn("[LLMConfig] save warn:", err?.message || err);
        }
        if (this.providerCooldownUntil) this.providerCooldownUntil.clear();
        const provs = this.getConfiguredProviders();
        this.activeProviderLabel = !merged.llmEnabled
            ? "Offline (Dimatikan)"
            : (provs.length > 0 ? provs[0].label : "Offline (API Key kosong)");
        return merged;
    }

    static setLLMConfigField(field, value) {
        const cfg = this.loadLLMConfig();
        const v = String(value || "").trim();
        const cleanVal = v.toUpperCase() === "CLEAR" ? "" : v;
        const map = {
            groq: "groqKey",
            groq_key: "groqKey",
            groq_model: "groqModel",
            groq_url: "groqUrl",
            gemini1: "geminiKey1",
            gemini_key1: "geminiKey1",
            gemini2: "geminiKey2",
            gemini_key2: "geminiKey2",
            gemini_model: "geminiModel",
            gemini_fallback: "geminiFallbackModel",
            custom_url: "customUrl",
            custom_key: "customKey",
            custom_model: "customModel",
            custom_label: "customLabel"
        };
        if (field === "enabled" || field === "llm_enabled") {
            cfg.llmEnabled = !(v === "false" || v === "0" || v === "off");
            this.saveLLMConfig(cfg);
            console.warn("[LLMConfig] llmEnabled=" + cfg.llmEnabled);
            return true;
        }
        const keyName = map[field];
        if (!keyName) {
            console.warn("[LLMConfig] Unknown field: " + field);
            return false;
        }
        cfg[keyName] = cleanVal;
        this.saveLLMConfig(cfg);
        const isSecret = keyName.toLowerCase().includes("key");
        console.warn("[LLMConfig] Updated " + keyName + (isSecret ? (" (len=" + cleanVal.length + ")") : ("=" + cleanVal)));
        return true;
    }

    static getConfiguredProviders() {
        if (!isOnlineTransportAvailable()) return [];
        const cfg = this.llmConfig || this.loadLLMConfig();
        if (!cfg.llmEnabled) return [];
        const list = [];
        if (cfg.customUrl && cfg.customKey && cfg.customModel) {
            list.push({
                id: "custom-openai",
                label: (cfg.customLabel || "Custom") + " " + cfg.customModel,
                type: "openai",
                url: cfg.customUrl,
                model: cfg.customModel,
                apiKey: cfg.customKey
            });
        }
        if (cfg.groqKey && cfg.groqModel) {
            list.push({
                id: "groq-primary",
                label: "Groq " + cfg.groqModel.replace(/^[^/]+\//, ""),
                type: "openai",
                url: cfg.groqUrl || "https://api.groq.com/openai/v1/chat/completions",
                model: cfg.groqModel,
                apiKey: cfg.groqKey
            });
        }
        if (cfg.geminiKey1 && cfg.geminiModel) {
            list.push({
                id: "gemini-key1-primary",
                label: "Gemini Key1 " + cfg.geminiModel,
                type: "gemini",
                model: cfg.geminiModel,
                apiKey: cfg.geminiKey1
            });
        }
        if (cfg.geminiKey2 && cfg.geminiModel) {
            list.push({
                id: "gemini-key2-primary",
                label: "Gemini Key2 " + cfg.geminiModel,
                type: "gemini",
                model: cfg.geminiModel,
                apiKey: cfg.geminiKey2
            });
        }
        if (cfg.geminiKey1 && cfg.geminiFallbackModel && cfg.geminiFallbackModel !== cfg.geminiModel) {
            list.push({
                id: "gemini-key1-fallback",
                label: "Gemini Key1 " + cfg.geminiFallbackModel,
                type: "gemini",
                model: cfg.geminiFallbackModel,
                apiKey: cfg.geminiKey1
            });
        }
        if (cfg.geminiKey2 && cfg.geminiFallbackModel && cfg.geminiFallbackModel !== cfg.geminiModel) {
            list.push({
                id: "gemini-key2-fallback",
                label: "Gemini Key2 " + cfg.geminiFallbackModel,
                type: "gemini",
                model: cfg.geminiFallbackModel,
                apiKey: cfg.geminiKey2
            });
        }
        return list;
    }

    static getProviderStatusLines() {
        const cfg = this.llmConfig || this.loadLLMConfig();
        const st = (k) => (k && k.length > 6 ? "§a[TERISI]" : "§7[KOSONG]");
        return [
            "§fStatus LLM: " + (cfg.llmEnabled ? "§aON" : "§cOFF") + " §7| Aktif: §b" + this.getActiveProviderLabel(),
            "§fGroq (" + (cfg.groqModel || "-") + "): " + st(cfg.groqKey),
            "§fGemini Key 1 (" + (cfg.geminiModel || "-") + "): " + st(cfg.geminiKey1),
            "§fGemini Key 2 (" + (cfg.geminiModel || "-") + "): " + st(cfg.geminiKey2),
            "§fCustom OpenAI: " + (cfg.customUrl && cfg.customKey && cfg.customModel ? ("§a[AKTIF] §7" + cfg.customModel) : "§7[KOSONG]")
        ].join("\n");
    }

    static async testLLMConnection(player) {
        if (!isOnlineTransportAvailable()) {
            if (player?.isValid) player.sendMessage("§e[LLM Test] §fMode Offline (tanpa @minecraft/server-net). Menu dan perintah chat lokal tetap aktif.");
            return;
        }
        const provs = this.getConfiguredProviders();
        if (provs.length === 0) {
            if (player?.isValid) player.sendMessage("§e[LLM Test] §fBelum ada API Key aktif (atau LLM sedang OFF). Isi Groq/Gemini Key dulu di menu ini.");
            return;
        }
        if (player?.isValid) player.sendMessage("§7[LLM Test] Menguji koneksi ke " + provs.length + " provider...");
        const t0 = Date.now();
        try {
            const res = await this.callGroqRaw("Reply ONLY JSON: {\"ok\":true,\"msg\":\"pong\"}", [], "ping", 40);
            const ms = Date.now() - t0;
            system.run(() => {
                if (player?.isValid) {
                    player.sendMessage("§a[LLM Test OK] §fProvider: §b" + this.getActiveProviderLabel() + " §7(" + ms + " ms) -> §aTersambung!");
                }
            });
        } catch (err) {
            system.run(() => {
                if (player?.isValid) {
                    player.sendMessage("§c[LLM Test GAGAL] §f" + (err?.message || "Cek API Key & permissions.json (@minecraft/server-net)!"));
                }
            });
        }
    }

    static getActiveProviderLabel() {
        if (!isOnlineTransportAvailable()) return "Offline (Local Edition)";
        if (this.activeProviderLabel) return this.activeProviderLabel;
        const provs = this.getConfiguredProviders();
        return provs.length > 0 ? provs[0].label : "Offline (API Key kosong)";
    }

    static getMemoryKey(rawKey) {
        const clean = String(rawKey || "default").toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 32);
        return "ai_mem_" + clean;
    }

    static loadMemory(rawKey) {
        try {
            const raw = world.getDynamicProperty(this.getMemoryKey(rawKey));
            if (typeof raw !== "string" || !raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    static saveMemory(rawKey, turns) {
        try {
            const trimmed = (turns || []).slice(-10).map((t) => ({
                role: t.role === "assistant" ? "assistant" : "user",
                content: String(t.content || "").slice(0, 260)
            }));
            let json = JSON.stringify(trimmed);
            while (json.length > 3200 && trimmed.length > 2) {
                trimmed.shift();
                json = JSON.stringify(trimmed);
            }
            world.setDynamicProperty(this.getMemoryKey(rawKey), json);
        } catch (err) {
            console.warn("[LLMBridge] saveMemory warn:", err);
        }
    }

    static getAllAIPs() {
        return [];
    }

    static getAIPName(aip) {
        return (aip?.nameTag || "AI Player").trim();
    }

    static isAllKeyword(message) {
        return /\b(semua|semuanya|kalian|all|everyone)\b/i.test(message || "");
    }

    static handleIncomingChatEvent(playerName, message) {
        const cleanMsg = String(message || "").trim();
        if (!cleanMsg || !playerName) return;
        // Dedup 15 tick agar tidak diproses 2x jika server memakai chatSend sekaligus scriptevent llm:chat
        const dedupKey = playerName + "|" + cleanMsg;
        const nowTick = globalThis.Main?.currentTick || 0;
        const prevTick = this.recentChatHandled?.get(dedupKey) || 0;
        if (nowTick - prevTick < 15) return;
        this.recentChatHandled?.set(dedupKey, nowTick);
        if (this.recentChatHandled && this.recentChatHandled.size > 40) this.recentChatHandled.clear();
        const player = world.getAllPlayers().find((p) => p.isValid && p.name === playerName);
        if (!player) return;

        const lower = cleanMsg.toLowerCase();
        // 0. Perintah eksplisit (!consoleAAIP, !cari, !all, !duelbot, !startwar, dll)
        if (tryHandleBangCommand(player, cleanMsg, lower, VALID_ACTIONS)) return;
        // 1. Multi-Bot Smart Chat Routing: jika menyebut nama salah satu bot di armada -> kirim khusus ke bot itu!
        for (const inst of RealBotManager.getOnlineBots()) {
            const bn = inst.getBotName().toLowerCase();
            const first = bn.split(/\s+/)[0];
            if (lower.includes(bn) || (first.length >= 3 && new RegExp("\\b" + first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(lower))) {
                this.askRealBot(player, cleanMsg, inst);
                return;
            }
        }
        // 1b. Keyword umum "ahmad / raja / kegelapan" -> bot utama
        if (RealBotManager.isOnline() && this.isRealBotKeyword(lower)) {
            this.askRealBot(player, cleanMsg, RealBotManager.getPrimaryBot());
            return;
        }
        // 2. Menyebut Semua / Kalian / All
        if (/^(@?ai\b|bot\b|semua\b|kalian\b|woi\s+semua\b|halo\s+semua\b)/i.test(lower)) {
            if (this.isAllKeyword(lower)) {
                this.askAllAIPs(player, cleanMsg);
            } else {
                this.askAI(player, cleanMsg, null);
            }
            return;
        }
        // 3. Menyebut nama spesifik AI Player yang aktif
        const aips = this.getAllAIPs();
        for (const aip of aips) {
            const name = this.getAIPName(aip);
            if (name.length >= 2 && lower.includes(name.toLowerCase())) {
                this.askAI(player, cleanMsg, aip);
                return;
            }
        }
        // 4. Jika hanya ada 1 player asli online (main solo bersama bot), chat biasa apa pun langsung dibalas bot terpilih!
        const realPlayers = world.getAllPlayers().filter((p) => p.isValid && !RealBotManager.isBotEntity(p) && !RealBotManager.isBotPlayerName(p.name));
        if (realPlayers.length <= 1) {
            const chosen = RealBotManager.getBotForPlayer(player);
            if (chosen?.isOnline()) {
                this.askRealBot(player, cleanMsg, chosen);
            } else if (aips.length > 0) {
                this.askAI(player, cleanMsg, null);
            }
        }
    }

    static isRealBotKeyword(message) {
        return /\b(ahmad|raja|kegelapan)\b/i.test(message || "");
    }

    static getInventorySummary() { return "kosong"; }
    static dropLoot() { return 0; }
    static dropLootAll(player, filter = "all") {
        if (RealBotManager.isOnline()) return RealBotManager.dropLoot(player, filter);
        player?.sendMessage("§e[Loot] Belum ada bot aktif.");
        return 0;
    }

    static openQuickAIPMenu(player, aip) {
        if (!player?.isValid || !aip?.isValid) return;
        const name = this.getAIPName(aip);
        const bb = aip.getMobComponent("BigBrainComponent");
        const state = bb?.root?.getLeafAddress?.() || "idle";
        const hpComp = aip.getComponent("minecraft:health");
        const hp = hpComp ? Math.round(hpComp.currentValue) : 40;
        const inv = this.getInventorySummary(aip);

        const form = new ActionFormData()
            .title("AI: " + name)
            .body("HP: " + hp + " | Aktivitas: " + state + "\nLLM: §b" + this.getActiveProviderLabel() + "§r\nTas: " + inv)
            .button("§bChat dengan " + name + " (Groq + Gemini)")
            .button("§e🎁 Ambil Hasil Kerja (Drop Loot)")
            .button("§aIkut Aku & Co-op (Follow)")
            .button("§6Tebang Kayu (Logging)")
            .button("§7Mining (Pilih Ore)")
            .button("§cBerburu Hewan (Hunt)")
            .button("§dPulang ke Base (Home)")
            .button("§2Survival Otomatis Bebas (Free)");

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            if (!aip.isValid) return;
            switch (res.selection) {
                case 0: this.openChatForm(player, aip); break;
                case 1: this.dropLoot(aip, player, "all", true); break;
                case 2: this.executeAction(aip, "follow", player, 240, true); break;
                case 3: this.executeAction(aip, "logging", player, 240, true); break;
                case 4: this.openMiningSubMenu(player, aip); break;
                case 5: this.executeAction(aip, "hunt", player, 240, true); break;
                case 6: this.executeAction(aip, "home", player, 120, true); break;
                case 7: this.executeAction(aip, "free", player, 0, true); break;
            }
        }).catch((err) => console.error("[LLMBridge] openQuickAIPMenu error:", err));
    }

    static openMiningSubMenu(player, aip) {
        if (!player?.isValid || !aip?.isValid) return;
        const ores = [
            { label: "§7Mining Batu (Stone)", action: "mining_stone" },
            { label: "§8Mining Coal", action: "mining_coal" },
            { label: "§fMining Iron", action: "mining_iron" },
            { label: "§6Mining Copper", action: "mining_copper" },
            { label: "§eMining Gold", action: "mining_gold" },
            { label: "§bMining Diamond", action: "mining_diamond" }
        ];
        const form = new ActionFormData().title("Mining: " + this.getAIPName(aip));
        for (const o of ores) form.button(o.label);
        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            const chosen = ores[res.selection];
            if (chosen && aip.isValid) this.executeAction(aip, chosen.action, player, 240, true);
        }).catch((err) => console.error("[LLMBridge] openMiningSubMenu error:", err));
    }

    static findTargetAIP(player, message) {
        const aips = this.getAllAIPs();
        if (aips.length === 0) return null;

        const lower = (message || "").toLowerCase();
        const pLoc = V3.fromEntity(player, overworld);

        for (const aip of aips) {
            const name = this.getAIPName(aip);
            if (name.length >= 2 && lower.includes(name.toLowerCase())) return aip;
        }

        let best = null;
        let bestDist = Infinity;
        for (const aip of aips) {
            const d = pLoc.distance(V3.fromEntity(aip, overworld));
            if (d < bestDist) { bestDist = d; best = aip; }
        }
        return best;
    }

    static executeAction() { return false; }

    static summonAllOnlineAIPs(player) {
        if (!player?.isValid) return 0;
        if (RealBotManager.isOnline()) {
            RealBotManager.teleportToPlayer(player);
            world.sendMessage("§b[AAIP] §fMemanggil §e" + RealBotManager.getBotName() + " §fke dekat §a" + player.name + "!");
            return 1;
        }
        player.sendMessage("§e[AAIP] Belum ada bot yang online.");
        return 0;
    }

    static assignTeamRoles(player) {
        if (!player?.isValid) return 0;
        const aips = this.getAllAIPs();
        if (aips.length === 0 && !RealBotManager.isOnline()) {
            player.sendMessage("§e[AI] Belum ada AI Player aktif di sekitar.");
            return 0;
        }
        const pLoc = V3.fromEntity(player, overworld);
        aips.sort((a, b) => pLoc.distance(V3.fromEntity(a, overworld)) - pLoc.distance(V3.fromEntity(b, overworld)));

        const roles = [
            { action: "follow", label: "Bodyguard & Co-op" },
            { action: "logging", label: "Penebang Kayu" },
            { action: "mining_iron", label: "Penambang Iron/Coal" },
            { action: "hunt", label: "Pemburu Makanan" },
            { action: "mining_coal", label: "Penambang Coal" },
            { action: "mining_stone", label: "Penambang Batu" }
        ];

        const summary = [];
        if (RealBotManager.isOnline()) {
            RealBotManager.setMode("follow", player, 300, "all", false);
            summary.push("§5Ahmad§7=§eBodyguard Player Asli");
        }
        aips.forEach((aip, i) => {
            const role = roles[i % roles.length];
            this.executeAction(aip, role.action, player, 300, false, i);
            summary.push("§b" + this.getAIPName(aip) + "§7=§e" + role.label);
        });
        world.sendMessage("§a[Tim AI] §fTugas dibagi: " + summary.join("§7, "));
        return aips.length + (RealBotManager.isOnline() ? 1 : 0);
    }

    static executeActionAll(player, action, durationSeconds = 240, announce = true, itemFilter = "all") {
        if (action === "come") return this.summonAllOnlineAIPs(player);
        if (action === "drop_loot") return this.dropLootAll(player, itemFilter);

        let count = 0;
        if (RealBotManager.isOnline()) {
            RealBotManager.setMode(action, player, durationSeconds, itemFilter, false, true);
            count++;
        }
        const aips = this.getAllAIPs();
        aips.forEach((aip, idx) => {
            if (this.executeAction(aip, action, player, durationSeconds, false, idx, itemFilter)) count++;
        });
        if (count === 0) {
            player?.sendMessage("§e[AI] Belum ada AI Player yang aktif.");
            return 0;
        }
        if (announce) {
            const label = ACTION_LABELS[action] || action;
            world.sendMessage("§a[AI Mode] §bSemua AI (" + count + ") §f→ §e" + label);
        }
        return count;
    }

    static openChatForm(player, preselectedAip = null) {
        if (!player?.isValid) return;
        const aips = this.getAllAIPs();
        const onlineBots = RealBotManager.getOnlineBots();
        if (aips.length === 0 && onlineBots.length === 0) {
            player.sendMessage("§e[AI] Belum ada Bot AI yang aktif di overworld.");
            return;
        }

        const total = aips.length + onlineBots.length;
        const options = [
            { kind: "ALL", label: "Semua Bot (" + total + ")" }
        ];
        for (const inst of onlineBots) {
            options.push({ kind: "BOT", botInst: inst, label: "👑 " + inst.getBotName() + " (" + inst.botId + ")" });
        }
        for (const a of aips) {
            options.push({ kind: "AIP", entity: a, label: this.getAIPName(a) });
        }

        let defaultIdx = Math.min(1, options.length - 1);
        if (preselectedAip === "ALL") {
            defaultIdx = 0;
        } else if (typeof preselectedAip === "string" && preselectedAip.startsWith("bot_")) {
            const idx = options.findIndex((o) => o.kind === "BOT" && o.botInst?.botId === preselectedAip);
            if (idx >= 0) defaultIdx = idx;
        } else if (preselectedAip === "REAL_BOT") {
            const selBot = RealBotManager.getBotForPlayer(player);
            const idx = options.findIndex((o) => o.kind === "BOT" && o.botInst?.botId === selBot?.botId);
            if (idx >= 0) defaultIdx = idx;
        } else if (preselectedAip && preselectedAip.isValid) {
            const idx = options.findIndex((o) => o.kind === "AIP" && o.entity.id === preselectedAip.id);
            if (idx >= 0) defaultIdx = idx;
        }

        const form = new ModalFormData()
            .title("Chat AI (" + this.getActiveProviderLabel() + ")")
            .dropdown("Target Bot", options.map((o) => o.label), { defaultValueIndex: defaultIdx })
            .textField("Pesan / Perintah", "Contoh: cari raw iron 16, ikut aku, serang, AFK di sini");

        form.show(player).then((res) => {
            if (res.canceled || !res.formValues) return;
            const chosen = options[Number(res.formValues[0]) || 0];
            const msg = String(res.formValues[1] || "").trim();
            if (!msg || !chosen) return;
            if (chosen.kind === "ALL") {
                for (const inst of onlineBots) this.askRealBot(player, msg, inst);
            } else if (chosen.kind === "BOT" && chosen.botInst) {
                this.askRealBot(player, msg, chosen.botInst);
            } else if (chosen.kind === "AIP") {
                this.askAI(player, msg, chosen.entity);
            }
        }).catch((err) => console.error("[LLMBridge] openChatForm error:", err));
    }

    static async callSingleProvider(provider, systemPrompt, pastMessages, userText, maxTokens) {
        return requestProviderCompletion(provider, systemPrompt, pastMessages, userText, maxTokens);
    }

    static async callGroqRaw(systemPrompt, pastMessages, userText, maxTokens = 260) {
        const providers = this.getConfiguredProviders();
        if (providers.length === 0) {
            return { reply: "", action: "chat", offline: true };
        }
        if (RealBotManager.isSubsystemTripped?.("llm")) {
            return { reply: "", action: "chat", offline: true };
        }
        let lastErr = null;
        for (const provider of providers) {
            const cd = this.providerCooldownUntil.get(provider.id) || 0;
            if (Main.currentTick < cd) continue;
            try {
                let rawContent = await this.callSingleProvider(provider, systemPrompt, pastMessages, userText, maxTokens);
                rawContent = String(rawContent || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
                rawContent = rawContent.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
                if (!rawContent) throw new Error(provider.id + " empty response");

                if (this.activeProviderLabel !== provider.label) {
                    console.warn("[LLMBridge] Switched active LLM provider to: " + provider.label);
                    this.activeProviderLabel = provider.label;
                }
                RealBotManager.recordSubsystemSuccess?.("llm");
                try {
                    return JSON.parse(rawContent);
                } catch {
                    return { reply: rawContent };
                }
            } catch (err) {
                lastErr = err;
                console.warn("[LLMBridge] Provider failed (" + provider.label + "), trying fallback:", err?.message || err);
                const cdSec = String(err?.message || "").includes("429") ? 240 : 60;
                this.providerCooldownUntil.set(provider.id, Main.currentTick + cdSec * TicksPerSecond);
            }
        }
        this.providerCooldownUntil.clear();
        RealBotManager.recordSubsystemFailure?.("llm", String(lastErr?.message || "all_providers_failed"));
        throw lastErr || new Error("All LLM providers failed");
    }

    static isPureQuestion(message) {
        const raw = String(message || "").trim();
        if (!raw) return false;
        const lower = raw.toLowerCase();
        // Buang sapaan/nama bot di awal (misal "Ahmad kenapa..." / "Hei Ahmad lagi ngapain?") agar deteksi akurat!
        const stripped = lower
            .replace(/^(?:(?:hei|hey|hai|halo|hallo|woi|woy|bro|bang|pak|mas)\s+)?(?:ahmad(?:\s+raja\s+kegelapan)?|raja\s+kegelapan|semua\s*ai|bot|ai)\s*[,:!\-]?\s*/i, "")
            .trim();
        if (!stripped) return true;

        // Permintaan sopan yang tetap merupakan PERINTAH nyata (bukan sekadar bertanya)
        const politeCommand = /\b(tolong|tlg|please|pls|coba|ayo|yuk|gas|buruan|cepetan|segera|bisa\s+tolong|bisa\s+bantu|minta\s+tolong|suruh)\b/.test(stripped);
        if (politeCommand) return false;

        // Pola kalimat tanya kuat bahasa Indonesia & Inggris
        const strongQuestion = /^(apa|apakah|kenapa|knp|mengapa|kok|gimana|bagaimana|berapa|brp|dimana|di\s*mana|dmn|kapan|siapa|sudahkah|udahkah|lagi\s+ngapain|lg\s+ngapain|sedang\s+apa|ngapain|what|where|why|how|when|who|are\s+you|do\s+you|have\s+you)\b/.test(stripped)
            || /\b(lagi\s+ngapain|lg\s+ngapain|sedang\s+ngapain|kenapa\s+(gak|ga|nggak|tidak|belum|blm)|kok\s+(gak|ga|nggak|tidak|belum|blm)|udah\s+dapat\s+berapa|dapat\s+berapa|dapet\s+berapa|ada\s+berapa|sisa\s+berapa|posisi\s*(mu|kamu|dimana|di\s*mana)|koordinat\s*(mu|kamu)|kamu\s+(dimana|di\s*mana|lagi\s+apa|sedang\s+apa)|tas\s*(mu|kamu)?\s*(penuh|kosong|isinya|ada\s+apa)|punya\s+.+\s*(gak|ga|nggak|tidak|belum|blm)\b|ada\s+.+\s*(gak|ga|nggak|tidak)\b|(sudah|udah)\s+.+\s*(belum|blm)\b)\b/.test(stripped);
        if (strongQuestion) return true;

        // Kalimat diakhiri tanda tanya (?) tanpa kata kerja perintah langsung di awal
        if (raw.endsWith("?")) {
            const directImperative = /^(cari|carikan|tebang|tambang|mining|gali|ikut|kawal|jaga|kasih|beri|bagi|drop|simpan|masukin|masukkan|taruh|ambil|ambilin|ambilkan|lebur|masak|craft|bikin|buat|bangun|pulang|pergi|jalan|naik|berhenti|stop|diam|afk|sini|kesini|kemari|tanam|panen|buang|kosongin|kosongkan|set|tandai)\b/.test(stripped);
            if (!directImperative) return true;
        }
        return false;
    }

    static async callGroq(systemPrompt, pastMessages, userText) {
        const obj = await this.callGroqRaw(systemPrompt, pastMessages, userText, 380);
        const foldItemQty = (rawItem, rawQty) => {
            let item = String(rawItem || "all").trim();
            const q = Number(rawQty);
            if (Number.isFinite(q) && q > 0 && !/\d/.test(item)) {
                item = item + ":" + Math.floor(q);
            }
            return item;
        };
        const intent = String(obj.intent || "").toLowerCase().trim();
        const isQuestionIntent = intent === "question" || intent === "chat" || intent === "talk" || intent === "info";
        const plan = (!isQuestionIntent && Array.isArray(obj.plan))
            ? obj.plan
                .filter((s) => s && VALID_ACTIONS.has(s.action) && s.action !== "chat")
                .slice(0, 6)
                .map((s) => ({
                    action: s.action,
                    item: foldItemQty(s.item, s.amount ?? s.count ?? s.quantity),
                    duration: Number(s.duration) || 90
                }))
            : [];
        return {
            intent: isQuestionIntent ? "question" : (intent || (plan.length > 0 || (VALID_ACTIONS.has(obj.action) && obj.action !== "chat") ? "command" : "question")),
            reply: String(obj.reply || "").trim(),
            action: (!isQuestionIntent && VALID_ACTIONS.has(obj.action)) ? obj.action : "chat",
            item: foldItemQty(obj.item, obj.amount ?? obj.count ?? obj.quantity),
            duration: Number(obj.duration) || 180,
            plan,
            offline: !!obj.offline
        };
    }

    static buildSystemPrompt(nameLabel, statusLine, extraPersona = "") {
        const lang = getLang();
        const personaLine = lang === "en"
            ? "You are " + nameLabel + " in Minecraft Bedrock. Reply in friendly, brief English (1 to 2 sentences). " + extraPersona
            : "Kamu adalah " + nameLabel + " di Minecraft Bedrock yang ramah, santai, dan berbahasa Indonesia singkat (maksimal 1-2 kalimat). " + extraPersona;
        const memLine = lang === "en"
            ? "You keep persistent chat memory and read your live inventory."
            : "Kamu punya ingatan percakapan permanen dan membaca isi tas aslimu secara real-time.";
        const rulesBlock = lang === "en"
            ? [
                "CORE RULES (DISTINGUISH QUESTIONS FROM COMMANDS):",
                "1. If the player asks a question, chats casually, or checks status/coordinates/inventory (e.g. 'where are you?', 'how many diamonds?', 'what are you doing?'), set intent='question', action='chat', plan=[] so you only reply and keep your current task.",
                "2. If the player gives a real command (e.g. 'mine diamond', 'go home', 'follow me', 'guard me', 'drop 5 iron', 'find village'), set intent='command' and set action or plan (up to 5 steps).",
                "Reply ONLY in valid JSON!",
                'Question example: {"intent": "question", "reply": "I am mining diamonds at Y:-54 and have 4 so far.", "action": "chat", "plan": []}',
                'Command example: {"intent": "command", "reply": "On it!", "action": "logging", "item": "all", "duration": 120}'
            ]
            : [
                "ATURAN UTAMA (WAJIB BEDAKAN PERTANYAAN vs PERINTAH):",
                "1. Jika pesan player adalah PERTANYAAN, OBROLAN, SAPAAN, CEK STATUS/KOORDINAT/ISI TAS (misal: 'lagi ngapain?', 'kamu dimana?', 'dapat berapa diamond?', 'halo'): isi intent='question', action='chat', plan=[] agar kamu hanya menjawab tanpa membatalkan tugas aktif.",
                "2. Jika pesan player adalah PERINTAH nyata (misal: 'cari diamond', 'simpan ke chest', 'ikut aku', 'kasih 5 iron', 'pulang'): isi intent='command' dan isi field action atau plan (maks 5 tahap).",
                "WAJIB balas HANYA dalam format JSON valid!",
                'Contoh PERTANYAAN: {"intent": "question", "reply": "Aku lagi mining diamond di Y:-54, baru dapat 4 diamond.", "action": "chat", "plan": []}',
                'Contoh PERINTAH: {"intent": "command", "reply": "Siap!", "action": "logging", "item": "all", "duration": 120}'
            ];
        return [
            personaLine,
            memLine,
            statusLine,
            ...rulesBlock,
            "Valid actions: chat, store_chest (item: all/all_force/name:qty), fetch_chest (item: name:qty), smelt_base (all/iron/gold/food), drop_loot (all/name:qty), follow, bodyguard, guard_base, farm, surface, come, logging, replant, mining_stone, mining_coal, mining_copper, mining_iron, mining_gold, mining_diamond, mining_redstone, mining_lapis, mining_emerald, find_item (item: any natural item/ore/mob drop e.g. raw_iron, raw_iron:16, obsidian, quartz, ancient_debris, ender_pearl, blaze_rod, slime_ball, or custom addon ore), remember_poi (item: custom place name at player pos), keep_player_loot (recover dead player's drops), hunt (all/food/steak/cow/pig/sheep/chicken/fish/squid/zombie/creeper/skeleton/spider/enderman), craft (diamond_armor/iron_armor/diamond_pickaxe/diamond_sword/shield/torch/bow/crafting_table/furnace/chest/bed/bread/golden_apple), equip_offhand (auto/totem/shield/torch/arrow/clear), build_shelter, build_tower, build_portal, find_structure (village/pillager_outpost/monument/mansion/ruined_portal/temple/shipwreck/mineshaft/stronghold/ancient_city/trial_chambers/igloo/fortress/bastion_remnant), goto (X Z or Safe Zone / remembered POI name), drop_junk, recover_loot, set_home, go_home, haul_loop, stop_haul, milestone_loop, stop_milestone, zone_pos1, zone_pos2, zone_radius, chest_only, no_break_off, destructive_on, destructive_off, safe_player_on, safe_player_off, heroic_rescue, kill_player, duel_player, stop_duel, basmi_mob, home, afk, free."
        ].join("\n");
    }

    static async askRealBot(player, message, targetBotInst = null) {
        if (!player?.isValid) return;
        const cleanMsg = (message || "").trim();
        if (!cleanMsg) return;
        const inst = targetBotInst || RealBotManager.getBotForPlayer(player) || RealBotManager.getPrimaryBot();
        if (!inst || !inst.isOnline()) {
            player.sendMessage("§e[AAIP] " + (inst?.getBotName?.() || RealBotManager.getBotName()) + " belum di-spawn! Spawn lewat Admin Tool.");
            return;
        }
        const busyKey = "REAL_BOT_" + (inst.botId || "bot_1");
        if (this.busyEntities.has(busyKey)) {
            player.sendMessage("§7[" + inst.getBotName() + " sedang berpikir, tunggu sebentar...]");
            return;
        }
        this.busyEntities.add(busyKey);
        const botName = inst.getBotName();
        world.sendMessage("§7[" + player.name + " → §5" + botName + "§7] §f" + cleanMsg);

        try {
            const b = inst.bot;
            const hp = Math.round(b.getComponent("minecraft:health")?.currentValue ?? 20);
            const loc = b.location;
            const inv = inst.getInventorySummary();
            const past = this.loadMemory("real_bot_" + (inst.botId || "ahmad"));

            const sys = this.buildSystemPrompt(
                botName + " (pemain asli SimulatedPlayer)",
                "Status aslimu: HP=" + hp + "/20, lokasi=X:" + Math.floor(loc.x) + " Y:" + Math.floor(loc.y) + " Z:" + Math.floor(loc.z) + ", mode=" + inst.mode + ", fraksi=" + WarManager.getTeamName(WarManager.getBotTeam(inst.botId)) + ", isi tas=" + inv + ". | Penglihatan sekitar: " + inst.getEnvironmentPerception() + " | Memori lokasi dunia: " + inst.getSpatialMemorySummary(8),
                "Gaya bicaramu agak dramatis dan keren seperti Raja Kegelapan tapi tetap kocak, setia, dan membantu teman mabar!"
            );
            const parsed = isOnlineTransportAvailable()
                ? await this.callGroq(sys, past, player.name + ": " + cleanMsg)
                : { ...parseOfflineIntent(cleanMsg, botName), plan: [], intent: "command", offline: true };

            past.push({ role: "user", content: player.name + ": " + cleanMsg });
            past.push({ role: "assistant", content: parsed.reply || "Siap!" });
            this.saveMemory("real_bot_" + (inst.botId || "ahmad"), past);

            system.run(() => {
                if (!inst.isOnline()) return;
                const lowerCmd = cleanMsg.toLowerCase();
                // Pelindung keras: jika pesan adalah PERTANYAAN murni (misal "lagi ngapain?", "kenapa belum simpan ke chest?", "dapet berapa diamond?") -> JANGAN ubah mode/target!
                const pureQuestion = parsed.intent === "question" || this.isPureQuestion(cleanMsg);
                if (pureQuestion) {
                    parsed.action = "chat";
                    parsed.plan = [];
                }

                const mentionsChest = /\b(chest|peti|barrel|tong)\b/.test(lowerCmd);
                const wantsStore = /(masukin|masukkan|simpan|taruh|taro|letak|store|deposit|isi|kosongin|kosongkan)/.test(lowerCmd);
                const wantsCraftChest = /(buat|bikin|craft)/.test(lowerCmd);
                if (!pureQuestion && mentionsChest && wantsStore && !wantsCraftChest) {
                    if (parsed.plan && parsed.plan.length > 0) {
                        for (const st of parsed.plan) {
                            if (st.action === "drop_loot") st.action = "store_chest";
                        }
                    } else if (parsed.action === "drop_loot" || parsed.action === "chat") {
                        parsed.action = "store_chest";
                    }
                }

                // Deteksi jumlah spesifik (misal "kasih 5 diamond", "simpan 2 stack kayu") agar tidak pernah memberi/menyimpan semuanya!
                let explicitQty = null;
                const stackMatch = lowerCmd.match(/\b(\d{1,2})\s*(?:stack|stak)\b/);
                if (stackMatch) {
                    explicitQty = Math.min(2304, Math.max(1, parseInt(stackMatch[1], 10) * 64));
                } else if (!/\b(koordinat|kordinat|coord|goto|menit|detik|jam|blok|meter)\b/.test(lowerCmd)) {
                    const numMatch = lowerCmd.match(/\b(\d{1,4})\b/);
                    if (numMatch) {
                        const n = parseInt(numMatch[1], 10);
                        if (n >= 1 && n <= 2304) explicitQty = n;
                    }
                }
                const wantsForceEmpty = /(kosongin|kosongkan|semua\s*total|all_force)/.test(lowerCmd);
                const applyItemGuards = (step) => {
                    if (!step) return;
                    if (step.action === "store_chest" && wantsForceEmpty && (!step.item || step.item === "all" || step.item === "semua")) {
                        step.item = "all_force";
                    }
                    if ((step.action === "drop_loot" || step.action === "store_chest" || step.action === "fetch_chest" || step.action === "smelt_base" || step.action === "find_item") && explicitQty && !/\d/.test(String(step.item || ""))) {
                        step.item = (step.item || "all") + ":" + explicitQty;
                    }
                };
                if (parsed.plan && parsed.plan.length > 0) {
                    for (const st of parsed.plan) applyItemGuards(st);
                } else {
                    applyItemGuards(parsed);
                }

                // Guard langsung untuk perintah Heroic Rescue / Safe Player / Mode Destructive / Terminator / Duel / Bunuh Player X via chat LLM!
                if (!pureQuestion) {
                    const wantsHeroicRescue = /(tolong\s*(aku|gue|gw|saya|dong|cepat|cepet|banget|plis|please)?\b|bantu\s*(aku|gue|gw|saya|dong|lawan|cepat)\b|selamat(kan|in)\s*(aku|gue|gw|saya)|help\s*me|\bdikepung\b|\bdiserang\b)/.test(lowerCmd);
                    const wantsSafePlayerOn = /(aktif|nyala|hidup|on).*(safe\s*player|aman\s*player)|safe\s*player\s*(on|aktif)/.test(lowerCmd);
                    const wantsSafePlayerOff = /(mati|nonaktif|off).*(safe\s*player|aman\s*player)|safe\s*player\s*(off|mati)/.test(lowerCmd);
                    const wantsVerboseOn = /(aktif|nyala|hidup|on).*(verbose|debug\s*chat|notif\s*chat)|(verbose|debug\s*chat)\s*(on|aktif)/.test(lowerCmd);
                    const wantsVerboseOff = /(mati|nonaktif|off|hening|diamkan|silent).*(verbose|debug\s*chat|notif\s*chat)|(verbose|debug\s*chat)\s*(off|mati)/.test(lowerCmd);
                    const wantsAdaptiveOn = /(aktif|nyala|hidup|on).*(adaptif|adaptive|kavaleri|cavalry|kuda\s*perang)|(adaptif|kavaleri)\s*(on|aktif)/.test(lowerCmd);
                    const wantsAdaptiveOff = /(mati|nonaktif|off).*(adaptif|adaptive|kavaleri|cavalry|kuda\s*perang)|(adaptif|kavaleri)\s*(off|mati)/.test(lowerCmd);
                    const wantsStopDestr = /(matikan|matiin|nonaktif|stop|berhenti).*(destructive|destruktif|terminator|jet)/.test(lowerCmd);
                    const wantsStopDuel = /(stop\s*duel|berhenti\s*(duel|serang|nyerang|ngejar)|damai|cukup\s*duel|ampun)/.test(lowerCmd);
                    const wantsDuel = /(ayo\s*(kita\s*)?duel|duel\s*(sama|dengan|yuk|gas|aku|gue|gw)|lawan\s*(aku|gue|gw)|tantang\s*duel|pvp\s*(sama|yuk|gas))/.test(lowerCmd);
                    const wantsDestrOn = /(aktif|nyala|hidup|pakai|ganti|switch|masuk).*(destructive|destruktif|terminator|jet\s*tempur)/.test(lowerCmd);
                    const wantsBasmiMob = /(basmi|hancurkan|ledakin|sapu|habisi).*(mob|monster|zombie|warden|wither|semua\s*musuh)/.test(lowerCmd);
                    const killVerb = /(bunuh|hajar|serang|ledakin|ledakkan|habisi|bantai|buru|terminator|sikat)/.test(lowerCmd);

                    if (wantsStopDestr) {
                        parsed.plan = [];
                        parsed.action = "destructive_off";
                    } else if (wantsStopDuel) {
                        parsed.plan = [];
                        parsed.action = "stop_duel";
                    } else if (wantsSafePlayerOn) {
                        parsed.plan = [];
                        parsed.action = "safe_player_on";
                    } else if (wantsSafePlayerOff) {
                        parsed.plan = [];
                        parsed.action = "safe_player_off";
                    } else if (wantsVerboseOn) {
                        parsed.plan = [];
                        parsed.action = "verbose_on";
                    } else if (wantsVerboseOff) {
                        parsed.plan = [];
                        parsed.action = "verbose_off";
                    } else if (wantsAdaptiveOn) {
                        parsed.plan = [];
                        parsed.action = "adaptive_on";
                    } else if (wantsAdaptiveOff) {
                        parsed.plan = [];
                        parsed.action = "adaptive_off";
                    } else if (wantsHeroicRescue) {
                        parsed.plan = [];
                        parsed.action = "heroic_rescue";
                    } else if (wantsDuel) {
                        parsed.plan = [];
                        parsed.action = "duel_player";
                    } else if (killVerb) {
                        // Cek apakah menyebut nama salah satu player online!
                        let matchedTarget = null;
                        try {
                            for (const op of world.getAllPlayers()) {
                                if (!op?.isValid || op.id === RealBotManager.bot?.id) continue;
                                const opLow = op.name.toLowerCase();
                                if (lowerCmd.includes(opLow) || (opLow.split(" ")[0].length >= 3 && lowerCmd.includes(opLow.split(" ")[0]))) {
                                    if (op.id !== player.id) { matchedTarget = op.name; break; }
                                }
                            }
                        } catch {}
                        if (matchedTarget) {
                            parsed.plan = [];
                            parsed.action = "kill_player";
                            parsed.item = matchedTarget;
                        } else if (wantsBasmiMob) {
                            parsed.plan = [];
                            parsed.action = "basmi_mob";
                        }
                    } else if (wantsDestrOn) {
                        parsed.plan = [];
                        parsed.action = "destructive_on";
                    } else if (wantsBasmiMob) {
                        parsed.plan = [];
                        parsed.action = "basmi_mob";
                    }
                }

                const hasPlan = parsed.plan && parsed.plan.length > 0;
                const tag = hasPlan
                    ? " §6[" + parsed.plan.map((s) => s.action).join(" → ") + "]"
                    : (parsed.action !== "chat" ? " §a[" + parsed.action + "]" : "");
                if (!parsed.reply && parsed.offline) {
                    if (hasPlan || parsed.action !== "chat") {
                        parsed.reply = tr("Siap, langsung jalan.", "On it.");
                    } else {
                        parsed.reply = tr(
                            "Mode Offline (API Key belum diisi). Buka !consoleAAIP -> [SISTEM] -> Pengaturan LLM & API Key untuk mengaktifkan chat AI.",
                            "Offline mode (no API key set). Open !consoleAAIP -> [SYSTEM] -> LLM & API Key Settings to enable AI chat."
                        );
                    }
                }
                if (parsed.reply) {
                    world.sendMessage("§5<" + botName + ">§r " + parsed.reply + tag);
                }
                if (parsed.stance && typeof inst.setCombatStance === "function") {
                    inst.setCombatStance(parsed.stance, player);
                }
                if (hasPlan) inst.setPlan(parsed.plan, player, true);
                else if (parsed.action !== "chat") inst.setMode(parsed.action, player, parsed.duration, parsed.item, false, true);
            });
        } catch (err) {
            console.error("[LLMBridge] askRealBot error:", err);
            system.run(() => {
                if (player.isValid) player.sendMessage("§c[" + botName + "] Semua API LLM (Groq & Gemini) gagal merespons sementara.");
            });
        } finally {
            system.runTimeout(() => this.busyEntities.delete(busyKey), 20);
        }
    }

    static async askAllAIPs(player, message) {
        if (!player?.isValid) return;
        const cleanMsg = (message || "").trim();
        if (!cleanMsg) return;

        const aips = this.getAllAIPs();
        const hasReal = RealBotManager.isOnline();
        const total = aips.length + (hasReal ? 1 : 0);
        if (total === 0) {
            player.sendMessage("§e[AI] Tidak ada AI Player yang aktif di overworld.");
            return;
        }
        if (this.busyEntities.has("ALL")) {
            player.sendMessage("§7[Semua AI sedang berpikir, tunggu sebentar...]");
            return;
        }
        this.busyEntities.add("ALL");

        world.sendMessage("§7[" + player.name + " → Semua AI (" + total + ")] §f" + cleanMsg);

        try {
            const rosterParts = aips.map((e) => this.getAIPName(e) + " (tas: " + this.getInventorySummary(e) + ")");
            if (hasReal) rosterParts.unshift(RealBotManager.getBotName() + " (tas: " + RealBotManager.getInventorySummary() + ")");
            const past = this.loadMemory("all_team");
            const systemPrompt = this.buildSystemPrompt(
                "tim AI Player",
                "Total AI aktif: " + total + ". Daftar & isi tas: " + rosterParts.join("; ") + "."
            );
            const parsed = await this.callGroq(systemPrompt, past, player.name + ": " + cleanMsg);

            past.push({ role: "user", content: player.name + ": " + cleanMsg });
            past.push({ role: "assistant", content: parsed.reply || "Siap!" });
            this.saveMemory("all_team", past);

            system.run(() => {
                if (parsed.intent === "question" || this.isPureQuestion(cleanMsg)) {
                    parsed.action = "chat";
                    parsed.plan = [];
                }
                const hasPlan = parsed.plan && parsed.plan.length > 0;
                const tag = hasPlan
                    ? " §6[" + parsed.plan.map((s) => s.action).join(" → ") + "]"
                    : (parsed.action !== "chat" ? " §a[" + parsed.action + "]" : "");
                if (parsed.reply) {
                    world.sendMessage("§b<Semua AI (" + total + ")>§r " + parsed.reply + tag);
                }
                if (hasPlan) {
                    if (RealBotManager.isOnline()) RealBotManager.setPlan(parsed.plan, player, true);
                    for (const e of this.getAllAIPs()) {
                        const bb = e.getMobComponent("BigBrainComponent");
                        // Legacy gm1_sky:aip removed in standalone AAIP
                    }
                } else if (parsed.action !== "chat") {
                    this.executeActionAll(player, parsed.action, parsed.duration, false, parsed.item);
                }
            });
        } catch (err) {
            console.error("[LLMBridge] askAllAIPs error:", err);
            system.run(() => {
                if (player.isValid) player.sendMessage("§c[AI] Semua API LLM gagal merespons sementara.");
            });
        } finally {
            system.runTimeout(() => this.busyEntities.delete("ALL"), 20);
        }
    }

    static async askAI(player, message, specificAip = null) {
        if (!player?.isValid) return;
        const cleanMsg = (message || "").trim();
        if (!cleanMsg) return;

        if (specificAip === "ALL" || (!specificAip && this.isAllKeyword(cleanMsg))) {
            return this.askAllAIPs(player, cleanMsg);
        }
        if (specificAip === "REAL_BOT" || (!specificAip && RealBotManager.isOnline() && this.isRealBotKeyword(cleanMsg))) {
            return this.askRealBot(player, cleanMsg);
        }

        const aip = (specificAip && specificAip.isValid) ? specificAip : this.findTargetAIP(player, cleanMsg);
        if (!aip) {
            if (RealBotManager.isOnline()) return this.askRealBot(player, cleanMsg);
            player.sendMessage("§e[AI] Tidak ada AI Player yang aktif di sekitar overworld.");
            return;
        }

        const aipName = this.getAIPName(aip);
        if (this.busyEntities.has(aip.id)) {
            player.sendMessage("§7[" + aipName + " sedang berpikir, tunggu sebentar...]");
            return;
        }
        this.busyEntities.add(aip.id);

        world.sendMessage("§7[" + player.name + " → " + aipName + "] §f" + cleanMsg);

        try {
            const bigBrain = aip.getMobComponent("BigBrainComponent");
            const currentState = bigBrain?.root?.getLeafAddress?.() || "idle";
            const pLoc = V3.fromEntity(player, overworld);
            const aLoc = V3.fromEntity(aip, overworld);
            const dist = Math.round(pLoc.distance(aLoc));
            const hpComp = aip.getComponent("minecraft:health");
            const hp = hpComp ? Math.round(hpComp.currentValue) : 40;
            const inv = this.getInventorySummary(aip);

            const past = this.loadMemory("aip_" + aipName);
            const systemPrompt = this.buildSystemPrompt(
                "pemain AI Minecraft bernama " + aipName,
                "Status aslimu sekarang: HP=" + hp + "/40, lokasi=X:" + Math.floor(aLoc.x) + " Y:" + Math.floor(aLoc.y) + " Z:" + Math.floor(aLoc.z) +
                ", jarak ke " + player.name + "=" + dist + " blok, aktivitas=" + currentState + ", isi tas=" + inv + "."
            );
            const parsed = await this.callGroq(systemPrompt, past, player.name + ": " + cleanMsg);

            past.push({ role: "user", content: player.name + ": " + cleanMsg });
            past.push({ role: "assistant", content: parsed.reply || "Oke!" });
            this.saveMemory("aip_" + aipName, past);

            system.run(() => {
                if (!aip.isValid) return;
                if (parsed.intent === "question" || this.isPureQuestion(cleanMsg)) {
                    parsed.action = "chat";
                    parsed.plan = [];
                }
                const hasPlan = parsed.plan && parsed.plan.length > 0;
                const tag = hasPlan
                    ? " §6[" + parsed.plan.map((s) => s.action).join(" → ") + "]"
                    : (parsed.action !== "chat" ? " §a[" + parsed.action + "]" : "");
                if (parsed.reply) {
                    world.sendMessage("§b<" + aipName + ">§r " + parsed.reply + tag);
                }
                if (hasPlan) {
                    // Legacy gm1_sky:aip removed in standalone AAIP
                } else if (parsed.action !== "chat") {
                    this.executeAction(aip, parsed.action, player, parsed.duration, false, 0, parsed.item);
                }
            });
        } catch (err) {
            console.error("[LLMBridge] askAI error:", err);
            system.run(() => {
                if (player.isValid) player.sendMessage("§c[AI] Semua API LLM gagal merespons sementara.");
            });
        } finally {
            system.runTimeout(() => this.busyEntities.delete(aip.id), 20);
        }
    }
}

LLMBridge.initialized = false;
export default LLMBridge;
