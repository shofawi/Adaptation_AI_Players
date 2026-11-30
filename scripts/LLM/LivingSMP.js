import { system, TicksPerSecond, world } from "@minecraft/server";
import { isOnlineTransportAvailable } from "LLM/LLMTransport";
import RealBotManager from "LLM/RealBotManager";

const AMBIENT_COOLDOWN_TICKS = 210 * TicksPerSecond; // 3.5 menit antar obrolan otomatis
const DEATH_COOLDOWN_TICKS = 90 * TicksPerSecond;    // 1.5 menit cooldown reaksi kematian

const OFFLINE_DEATH_LINES = [
    (who, cause) => "Waduh " + who + " kena " + cause + ", ketik !amankan kalau mau kubantu jaga barangmu.",
    (who, cause) => "Sabar " + who + ", " + cause + " emang nyebelin. Aku siap bantu balas.",
    (who) => who + " tumbang. Cepat balik sebelum barangnya hilang!"
];

const OFFLINE_NIGHT_LINES = [
    (day) => "Hari ke-" + day + " mulai gelap, siap-siap tidur atau nyalakan obor.",
    () => "Matahari sudah turun, mob mulai keluar. Hati-hati di luar base.",
    () => "Malam tiba, kalau mau aman ketik ikut aku atau kawal aku."
];

const OFFLINE_BANTER_PAIRS = [
    ["Stok kayu sama batu lumayan aman, habis ini enaknya cari diamond.", "Gas, aku jaga belakang kalau ada mob muncul."],
    ["Kamu sudah cek chest base belum?", "Sudah, masih cukup ruang buat hasil tambang berikutnya."],
    ["Di sekitar sini kayaknya masih banyak gua belum dijelajahi.", "Nanti kita cek bareng, jangan lupa bawa obor."]
];

class LivingSMP {
    static init(llmBridge) {
        if (this.initialized) return;
        this.initialized = true;
        this.bridge = llmBridge;
        this.lastAutoChatTick = -AMBIENT_COOLDOWN_TICKS;
        this.lastDeathReactTick = -DEATH_COOLDOWN_TICKS;
        this.lastNightDay = -1;

        if (world.getDynamicProperty("ai_living_smp") === undefined) {
            world.setDynamicProperty("ai_living_smp", true);
        }

        // 1. Reaksi saat player manusia mati
        world.afterEvents.entityDie.subscribe((ev) => {
            try {
                if (!this.isEnabled()) return;
                const dead = ev.deadEntity;
                if (!dead || dead.typeId !== "minecraft:player") return;
                if (RealBotManager.isBotEntity(dead) || RealBotManager.isBotPlayerName(dead.name)) return;
                if (Main.currentTick - this.lastDeathReactTick < DEATH_COOLDOWN_TICKS) return;

                const bots = RealBotManager.getOnlineBots();
                if (bots.length === 0) return;

                const dLoc = dead.location;
                let nearest = bots[0];
                let bestD = Infinity;
                for (const b of bots) {
                    const bl = b.bot?.location;
                    if (!bl) continue;
                    const d = Math.hypot(dLoc.x - bl.x, dLoc.z - bl.z);
                    if (d < bestD) { bestD = d; nearest = b; }
                }

                const cause = ev.damageSource?.damagingEntity?.typeId?.replace("minecraft:", "")
                    || ev.damageSource?.cause || "sesuatu";
                this.lastDeathReactTick = Main.currentTick;
                this.lastAutoChatTick = Main.currentTick;

                const botName = nearest.getBotName();
                system.runTimeout(() => {
                    this.sendAmbientSingle(
                        botName,
                        "Player " + dead.name + " baru saja mati karena " + cause + " (jarak " + Math.round(bestD) + " blok darimu). Beri 1 kalimat reaksi santai/lucu/simpati singkat bahasa Indonesia!",
                        OFFLINE_DEATH_LINES[Math.floor(Math.random() * OFFLINE_DEATH_LINES.length)](dead.name, cause)
                    );
                }, 30);
            } catch (err) {
                console.error("[LivingSMP] death react error:", err);
            }
        });

        // 2. Cek periodik: malam tiba + 2 bot saling sapa singkat
        system.runInterval(() => {
            try {
                if (!this.isEnabled()) return;
                const realPlayers = world.getAllPlayers().filter(
                    (p) => p.isValid && !RealBotManager.isBotEntity(p) && !RealBotManager.isBotPlayerName(p.name)
                );
                if (realPlayers.length === 0) return;
                if (Main.currentTick - this.lastAutoChatTick < AMBIENT_COOLDOWN_TICKS) return;

                const bots = RealBotManager.getOnlineBots();
                if (bots.length === 0) return;

                const timeOfDay = world.getTimeOfDay();
                const day = world.getDay();
                if (timeOfDay >= 12700 && timeOfDay <= 13500 && this.lastNightDay !== day) {
                    this.lastNightDay = day;
                    this.lastAutoChatTick = Main.currentTick;
                    const chosen = bots[Math.floor(Math.random() * bots.length)];
                    this.sendAmbientSingle(
                        chosen.getBotName(),
                        "Matahari baru saja terbenam dan malam tiba di Minecraft (hari ke-" + day + "). Ucapkan 1 kalimat singkat santai bahasa Indonesia mengingatkan teman-teman mabar soal malam/monster/tidur.",
                        OFFLINE_NIGHT_LINES[Math.floor(Math.random() * OFFLINE_NIGHT_LINES.length)](day)
                    );
                    return;
                }

                if (bots.length >= 2) {
                    const p0 = realPlayers[Math.floor(Math.random() * realPlayers.length)];
                    const pLoc = p0.location;
                    const near = bots.filter((b) => {
                        const bl = b.bot?.location;
                        return bl && Math.hypot(pLoc.x - bl.x, pLoc.z - bl.z) <= 48;
                    });
                    if (near.length >= 2) {
                        const b1 = near[0];
                        const b2 = near[1];
                        this.lastAutoChatTick = Main.currentTick;
                        this.sendAmbientBanter(
                            b1.getBotName(),
                            b2.getBotName(),
                            b1.getInventorySummary(),
                            b2.getInventorySummary()
                        );
                    }
                }
            } catch (err) {
                console.error("[LivingSMP] interval error:", err);
            }
        }, 200);

        console.warn("[LivingSMP] Ready (Multi-Bot + Offline Templates, enabled=" + this.isEnabled() + ")");
    }

    static isEnabled() {
        return world.getDynamicProperty("ai_living_smp") !== false;
    }

    static toggle() {
        const next = !this.isEnabled();
        world.setDynamicProperty("ai_living_smp", next);
        world.sendMessage("§d[SMP Hidup] §fMode obrolan & reaksi otomatis AI: " + (next ? "§aAKTIF" : "§cNONAKTIF"));
        return next;
    }

    static async sendAmbientSingle(botName, situationPrompt, offlineFallback) {
        try {
            const canLLM = isOnlineTransportAvailable() && (this.bridge.getConfiguredProviders?.().length || 0) > 0;
            let reply = offlineFallback;
            if (canLLM) {
                const sys = "Kamu adalah pemain AI Minecraft bernama " + botName + ". Balas HANYA JSON valid: {\"reply\": \"1 kalimat sangat singkat santai bahasa Indonesia\"}.";
                const res = await this.bridge.callGroqRaw(sys, [], situationPrompt, 120);
                if (res?.reply) reply = res.reply;
            }
            if (!reply) return;
            system.run(() => {
                world.sendMessage("§b<" + botName + ">§r " + reply);
            });
        } catch (err) {
            console.warn("[LivingSMP] single chat skipped:", err?.message || err);
        }
    }

    static async sendAmbientBanter(name1, name2, inv1, inv2) {
        try {
            const pair = OFFLINE_BANTER_PAIRS[Math.floor(Math.random() * OFFLINE_BANTER_PAIRS.length)];
            let l1 = pair[0];
            let l2 = pair[1];
            const canLLM = isOnlineTransportAvailable() && (this.bridge.getConfiguredProviders?.().length || 0) > 0;
            if (canLLM) {
                const sys = [
                    "Buat dialog super singkat (masing-masing 1 kalimat pendek santai bahasa Indonesia) antara 2 pemain AI Minecraft yang sedang mabar survival: " + name1 + " dan " + name2 + ".",
                    "Isi tas " + name1 + ": " + inv1 + ". Isi tas " + name2 + ": " + inv2 + ".",
                    "Balas HANYA JSON valid: {\"line1\": \"ucapan " + name1 + "\", \"line2\": \"balasan " + name2 + "\"}"
                ].join("\n");
                const res = await this.bridge.callGroqRaw(sys, [], "Buat 1 percakapan singkat natural tentang survival mereka.", 180);
                if (res?.line1) {
                    l1 = String(res.line1).trim();
                    l2 = String(res.line2 || "").trim();
                }
            }
            if (!l1) return;
            system.run(() => {
                world.sendMessage("§b<" + name1 + ">§r " + l1);
                if (l2) {
                    system.runTimeout(() => {
                        world.sendMessage("§b<" + name2 + ">§r " + l2);
                    }, 50);
                }
            });
        } catch (err) {
            console.warn("[LivingSMP] banter skipped:", err?.message || err);
        }
    }
}

LivingSMP.initialized = false;
export default LivingSMP;
