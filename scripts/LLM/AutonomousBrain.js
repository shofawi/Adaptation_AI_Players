import { system, TicksPerSecond, world } from "@minecraft/server";
import { isOnlineTransportAvailable } from "LLM/LLMTransport";
import RealBotManager from "LLM/RealBotManager";

const BOT_THINK_WITH_PLAYERS = 65 * TicksPerSecond; // ~1 menit saat ada player
const BOT_THINK_EMPTY = 180 * TicksPerSecond;       // 3 menit saat 0 player asli

const ALLOWED_AUTO_ACTIONS = new Set([
    "logging", "replant", "mining_stone", "mining_coal", "mining_copper",
    "mining_iron", "mining_gold", "mining_diamond", "mining_redstone", "mining_lapis", "mining_emerald",
    "hunt", "craft", "store_chest", "smelt_base", "farm", "guard_base", "surface", "drop_junk", "go_home", "home", "free"
]);

class AutonomousBrain {
    static init(llmBridge) {
        if (this.initialized) return;
        this.initialized = true;
        this.bridge = llmBridge;
        this.lastThinkByBot = new Map();
        this.thinking = false;
        this.offlineCycleIdx = 0;
        RealBotManager.urgentThinkCallback = (reason) => this.requestUrgentThink(reason);

        if (world.getDynamicProperty("ai_autonomous_brain") === undefined) {
            world.setDynamicProperty("ai_autonomous_brain", true);
        }

        system.runInterval(() => {
            try {
                if (!this.isEnabled() || this.thinking) return;
                const onlineBots = RealBotManager.getOnlineBots();
                if (onlineBots.length === 0) return;

                const realPlayers = world.getAllPlayers().filter(
                    (p) => p.isValid && !RealBotManager.isBotEntity(p) && !RealBotManager.isBotPlayerName(p.name)
                );
                const interval = realPlayers.length > 0 ? BOT_THINK_WITH_PLAYERS : BOT_THINK_EMPTY;
                const canUseLLM = isOnlineTransportAvailable() && (this.bridge.getConfiguredProviders?.().length || 0) > 0;

                for (const inst of onlineBots) {
                    const busyMode = inst.mode !== "free" || inst.playerCommandActive
                        || !!inst.milestoneLoop?.active
                        || !!inst.haulConfig
                        || (inst.planQueue && inst.planQueue.length > 0);
                    if (busyMode) continue;

                    const lastTick = this.lastThinkByBot.get(inst.botId) || 0;
                    if (Main.currentTick - lastTick < interval) continue;
                    this.lastThinkByBot.set(inst.botId, Main.currentTick);

                    if (canUseLLM && inst.botId === RealBotManager.getPrimaryBot()?.botId) {
                        this.thinkOnlineForBot(inst, realPlayers);
                    } else {
                        this.applyOfflineSurvivalPlan(inst, realPlayers);
                    }
                    break;
                }
            } catch (err) {
                console.error("[AutonomousBrain] tick error:", err);
            }
        }, 100);

        console.warn("[AutonomousBrain] Ready (AAIP Standalone + Offline Heuristic, enabled=" + this.isEnabled() + ")");
    }

    static isEnabled() {
        return world.getDynamicProperty("ai_autonomous_brain") !== false;
    }

    static toggle() {
        const next = !this.isEnabled();
        world.setDynamicProperty("ai_autonomous_brain", next);
        world.sendMessage("§e[AAIP Brain] §fOtak mandiri AI: " + (next ? "§a[ON]" : "§c[OFF]"));
        return next;
    }

    static getTimeLabel() {
        const t = world.getTimeOfDay();
        if (t < 6000) return "Pagi";
        if (t < 12000) return "Siang/Sore";
        if (t < 13500) return "Senja";
        return "Malam";
    }

    static requestUrgentThink(reason) {
        const primary = RealBotManager.getPrimaryBot();
        if (!this.isEnabled() || this.thinking || !primary?.isOnline()) return;
        if (primary.mode !== "free" || primary.playerCommandActive || primary.milestoneLoop?.active) return;
        this.lastThinkByBot.set(primary.botId, Main.currentTick);
        const realPlayers = world.getAllPlayers().filter((p) => p.isValid && !RealBotManager.isBotEntity(p) && !RealBotManager.isBotPlayerName(p.name));
        const canUseLLM = isOnlineTransportAvailable() && (this.bridge.getConfiguredProviders?.().length || 0) > 0;
        if (canUseLLM) {
            this.thinkOnlineForBot(primary, realPlayers, reason);
        } else {
            this.applyOfflineSurvivalPlan(primary, realPlayers);
        }
    }

    static chooseOfflineSurvivalPlan(inst) {
        const prog = inst.getProgressionInfo?.() || {};
        const pickTier = typeof inst.getPickaxeTier === "function" ? inst.getPickaxeTier() : 0;
        const usedSlots = prog.usedSlots ?? 0;
        const cookedFood = prog.cookedFoodStock ?? 8;
        const rawOres = typeof inst.countItems === "function"
            ? inst.countItems((id) => id.includes("raw_iron") || id.includes("raw_gold") || id.includes("raw_copper"))
            : 0;
        const hasHome = !!inst.homeLocation;
        const tod = world.getTimeOfDay();
        const isNight = tod >= 12500 && tod <= 23200;

        if (hasHome && usedSlots >= 24 && Main.currentTick >= (inst.baseChestsFullUntilTick || 0)) {
            return {
                thought: "Tas mulai penuh, balik setor hasil ke chest base dulu.",
                steps: [
                    { action: "go_home", item: "all", duration: 150 },
                    { action: "store_chest", item: "all", duration: 90 }
                ]
            };
        }
        if (cookedFood < 6) {
            return {
                thought: "Bekal makanan menipis, berburu hewan dulu di sekitar.",
                steps: [{ action: "hunt", item: "all", duration: 120 }]
            };
        }
        if (pickTier < 1) {
            return {
                thought: "Belum punya pickaxe, cari kayu dulu untuk alat dasar.",
                steps: [{ action: "logging", item: "all", duration: 110 }]
            };
        }
        if (pickTier < 2) {
            return {
                thought: "Lanjut ambil batu biar bisa upgrade ke alat batu.",
                steps: [{ action: "mining_stone", item: "all", duration: 120 }]
            };
        }
        if (pickTier < 3) {
            const coal = typeof inst.countItems === "function"
                ? inst.countItems((id) => id === "minecraft:coal" || id === "minecraft:charcoal")
                : 0;
            if (coal < 2) {
                return {
                    thought: "Cari coal dulu untuk obor dan bahan bakar smelt.",
                    steps: [{ action: "mining_coal", item: "all", duration: 120 }]
                };
            }
            return {
                thought: "Waktunya cari iron buat upgrade armor dan alat.",
                steps: [{ action: "mining_iron", item: "all", duration: 180 }]
            };
        }
        if (hasHome && rawOres >= 8) {
            return {
                thought: "Raw ore lumayan banyak, smelt dulu di furnace base.",
                steps: [
                    { action: "go_home", item: "all", duration: 120 },
                    { action: "smelt_base", item: "all", duration: 120 }
                ]
            };
        }
        if (isNight && hasHome && Math.random() < 0.45) {
            return {
                thought: "Sudah malam, patroli jaga area base dulu.",
                steps: [{ action: "guard_base", item: "all", duration: 150 }]
            };
        }
        if (prog.stage === "DIAMOND_AGE") {
            return {
                thought: "Perlengkapan iron aman, lanjut berburu diamond.",
                steps: [{ action: "mining_diamond", item: "all", duration: 200 }]
            };
        }

        const pool = [
            { thought: "Lanjut tebang kayu buat stok bahan bangunan.", steps: [{ action: "logging", item: "all", duration: 110 }] },
            { thought: "Cari tambahan iron dan ore di bawah tanah.", steps: [{ action: "mining_iron", item: "all", duration: 180 }] },
            { thought: "Keliling cari diamond di lapisan dalam.", steps: [{ action: "mining_diamond", item: "all", duration: 200 }] },
            { thought: "Cek ladang dan stok makanan sekitar.", steps: [{ action: "hunt", item: "all", duration: 110 }] },
            { thought: "Kelola panen dan ternak sebentar.", steps: [{ action: "farm", item: "all", duration: 120 }] }
        ];
        const chosen = pool[this.offlineCycleIdx % pool.length];
        this.offlineCycleIdx++;
        return chosen;
    }

    static applyOfflineSurvivalPlan(inst, realPlayers) {
        if (!inst?.isOnline() || inst.isLowPowerMode?.()) return;
        const plan = this.chooseOfflineSurvivalPlan(inst);
        if (!plan || !plan.steps || plan.steps.length === 0) return;
        const name = inst.getBotName();
        console.warn("[AutonomousBrain] Offline plan (" + name + "): " + plan.steps.map((s) => s.action).join(" -> "));
        if (plan.thought && realPlayers.length > 0 && inst.verboseChatEnabled) {
            world.sendMessage("§e<" + name + "> §f" + plan.thought);
        }
        inst.setPlan(plan.steps, null, false);
    }

    static async thinkOnlineForBot(inst, realPlayers, triggerReason = "") {
        if (!inst?.isOnline()) return;
        if (inst.isLowPowerMode?.() || inst.isSubsystemTripped?.("llm")) {
            this.applyOfflineSurvivalPlan(inst, realPlayers);
            return;
        }
        this.thinking = true;
        try {
            const b = inst.bot;
            const name = inst.getBotName();
            const inv = inst.getInventorySummary();
            const hp = Math.round(b.getComponent("minecraft:health")?.currentValue ?? 20);
            const hunger = Math.round(b.getComponent("minecraft:player.hunger")?.currentValue ?? 20);
            const loc = b.location;
            const timeLabel = this.getTimeLabel();
            const day = world.getDay();

            let nearestInfo = "0 player asli online (kamu menjaga dunia sendirian)";
            if (realPlayers.length > 0) {
                let bestD = Infinity;
                let nearestPlayer = null;
                for (const p of realPlayers) {
                    const d = Math.hypot(p.location.x - loc.x, p.location.z - loc.z);
                    if (d < bestD) { bestD = d; nearestPlayer = p; }
                }
                if (nearestPlayer) {
                    nearestInfo = nearestPlayer.name + " (" + Math.round(bestD) + " blok)";
                }
            }

            const past = this.bridge.loadMemory("real_bot_" + (inst.botId || "bot_1"));
            const sys = [
                "Kamu adalah " + name + " (pemain asli SimulatedPlayer) yang sedang survival mandiri di Minecraft.",
                "Gaya bicaramu santai, setia, dan kocak dalam bahasa Indonesia.",
                "Kondisi aslimu: Hari ke-" + day + " (" + timeLabel + "), HP=" + hp + "/20, Lapar=" + hunger + "/20, lokasi=X:" + Math.floor(loc.x) + " Y:" + Math.floor(loc.y) + " Z:" + Math.floor(loc.z) + ", mode=" + inst.mode + ", player terdekat=" + nearestInfo + ", isi tas=" + inv + ".",
                "Penglihatan radius nyatamu: " + inst.getEnvironmentPerception(),
                "Memori lokasi duniamu: " + inst.getSpatialMemorySummary(6),
                (triggerReason ? "Pemicu Watchdog: " + triggerReason + "." : "Evaluasi lingkungan nyatamu di atas sebelum memilih aksi!"),
                "Aturan cerdas: IKUTI TAHAP PROGRESI di atas! Jika Progres=RETURN_HOME_DEPOSIT (tas >=24/36 & punya Base) -> WAJIB go_home; jika Progres=FOOD_PREP (makanan matang <8) -> hunt; jika Progres=IRON_AGE -> mining_iron; jika Progres=DIAMOND_AGE -> mining_diamond; jika Progres=ENDGAME -> variasi mining/hunt/farm/logging + go_home setor chest.",
                'WAJIB balas HANYA JSON valid: {"thought": "1 kalimat singkat bahasa Indonesia", "plan": [{"action": "mining_iron", "item": "all", "duration": 75}]}',
                "Action valid: logging, replant, mining_stone, mining_coal, mining_copper, mining_iron, mining_gold, mining_diamond, mining_redstone, mining_lapis, mining_emerald, hunt, craft, store_chest, smelt_base, farm, guard_base, surface, drop_junk, go_home, free (maks 2 langkah, duration 45-120)."
            ].join("\n");

            const obj = await this.bridge.callGroqRaw(sys, past.slice(-4), "Cek kondisimu dan putuskan aksi survival mandirimu sekarang.", 200);
            if (obj?.offline) {
                this.applyOfflineSurvivalPlan(inst, realPlayers);
                return;
            }
            const thought = String(obj?.thought || obj?.reply || "").trim();
            const rawPlan = Array.isArray(obj?.plan) ? obj.plan : (obj?.action ? [{ action: obj.action, duration: obj.duration || 75 }] : []);
            const DEEP_MINE_ACTIONS = new Set(["mining_iron", "mining_gold", "mining_diamond", "mining_redstone", "mining_lapis"]);
            const steps = rawPlan
                .filter((s) => s && ALLOWED_AUTO_ACTIONS.has(s.action) && s.action !== "home")
                .slice(0, 2)
                .map((s) => ({
                    action: s.action,
                    item: s.item || "all",
                    duration: Math.max(DEEP_MINE_ACTIONS.has(s.action) ? 180 : 45, Math.min(300, Number(s.duration) || (DEEP_MINE_ACTIONS.has(s.action) ? 200 : 75)))
                }));

            if (steps.length > 0 && inst.isOnline() && inst.mode === "free" && !inst.playerCommandActive) {
                const actionSummary = steps.map((s) => s.action).join(" -> ");
                console.warn("[AutonomousBrain] " + name + " decided: " + actionSummary + " | " + thought);
                if (thought && realPlayers.length > 0 && inst.verboseChatEnabled) {
                    world.sendMessage("§e<" + name + "> §f" + thought);
                }
                inst.setPlan(steps, null, false);
            }
        } catch (err) {
            console.warn("[AutonomousBrain] thinkOnlineForBot warn:", err?.message || err);
            this.applyOfflineSurvivalPlan(inst, realPlayers);
        } finally {
            this.thinking = false;
        }
    }
}

AutonomousBrain.initialized = false;
export default AutonomousBrain;
