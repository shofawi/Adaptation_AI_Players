import { CommandPermissionLevel, ItemStack, PlayerPermissionLevel, system, world } from "@minecraft/server";
import RealBotManager from "LLM/RealBotManager";
import { tr } from "LLM/bot/Lang";

export const CONSOLE_ITEM_ID = "aaip:console_device";
export const CONSOLE_STICK_NAME = "§d§lAAIP Operator Console";
const LEGACY_CONSOLE_NAME = "§e[AAIP Console]";
const CONSOLE_STICK_LORE = [
    "§7Adaptation AI Players",
    "§fKhusus Operator (OP)",
    "§bJongkok + Klik Kanan §7untuk buka menu",
    "§7Anti-craft | Hilang? Ketik §e!consoleAAIP"
];

class ConsoleManager {
    static init() {
        if (this.initialized) return;
        this.initialized = true;
        this.lastOpenTickByPlayer = new Map();

        // 1. Auto-give AAIP Console Stick ke Operator saat login & saat respawn setelah mati!
        world.afterEvents.playerSpawn.subscribe((ev) => {
            try {
                const player = ev.player;
                if (!player?.isValid) return;
                if (RealBotManager.isBotEntity(player) || RealBotManager.isBotPlayerName(player.name)) return;
                system.runTimeout(() => {
                    try {
                        if (!player?.isValid) return;
                        if (this.isOperator(player)) {
                            this.giveConsoleStick(player, false);
                        }
                    } catch {}
                }, 15);
            } catch {}
        });

        // 2. Trigger Console Stick: HANYA Operator + Jongkok + Klik Kanan! Member otomatis ditolak!
        world.afterEvents.itemUse.subscribe((ev) => {
            try {
                const player = ev.source;
                const item = ev.itemStack;
                if (!player?.isValid || !item) return;
                if (RealBotManager.isBotEntity(player) || RealBotManager.isBotPlayerName(player.name)) return;
                if (!this.isConsoleStick(item)) return;

                if (!this.isOperator(player)) {
                    player.sendMessage(tr(
                        "§c[AAIP] Hanya Operator (OP) yang dapat menggunakan AAIP Console.",
                        "§c[AAIP] Only Operators (OP) can use the AAIP Console."
                    ));
                    this.stripConsoleStickFromNonOp(player);
                    return;
                }

                if (!player.isSneaking) {
                    try {
                        player.onScreenDisplay?.setActionBar(tr(
                            "§e[AAIP Console] §fJongkok + Klik Kanan untuk membuka menu",
                            "§e[AAIP Console] §fSneak + Right Click to open menu"
                        ));
                    } catch {}
                    return;
                }

                const now = globalThis.Main?.currentTick || 0;
                const last = this.lastOpenTickByPlayer.get(player.id) || 0;
                if (now - last < 10) return;
                this.lastOpenTickByPlayer.set(player.id, now);

                system.run(() => {
                    try {
                        RealBotManager.openQuickMenu(player);
                    } catch (err) {
                        console.error("[ConsoleManager] openQuickMenu error:", err);
                    }
                });
            } catch (err) {
                console.error("[ConsoleManager] itemUse error:", err);
            }
        });

        // 3. Jika versi server mendukung chatSend langsung -> tangani !consoleAAIP secara senyap juga!
        if (world.beforeEvents?.chatSend) {
            world.beforeEvents.chatSend.subscribe((ev) => {
                try {
                    const msg = String(ev.message || "").trim().toLowerCase();
                    if (msg === "!consoleaaip") {
                        ev.cancel = true;
                        const sender = ev.sender;
                        system.run(() => this.handleConsoleCommand(sender));
                    }
                } catch {}
            });
        }

        // 4. Pastikan semua OP yang sudah online saat reload langsung punya stick
        system.runTimeout(() => {
            try {
                for (const p of world.getAllPlayers()) {
                    if (!p?.isValid) continue;
                    if (RealBotManager.bot?.id && p.id === RealBotManager.bot.id) continue;
                    if (this.isOperator(p)) this.giveConsoleStick(p, false);
                }
            } catch {}
        }, 40);

        console.warn("[ConsoleManager] Ready (Operator-only AAIP Console Stick + !consoleAAIP)");
    }

    static isOperator(player) {
        if (!player?.isValid) return false;
        try {
            if (typeof player.isOp === "function") {
                return !!player.isOp();
            }
        } catch {}
        try {
            if (player.playerPermissionLevel !== undefined) {
                if (player.playerPermissionLevel === PlayerPermissionLevel?.Operator) return true;
                const s = String(player.playerPermissionLevel).toLowerCase();
                if (s === "operator" || s === "2") return true;
            }
        } catch {}
        try {
            if (player.commandPermissionLevel !== undefined) {
                if (player.commandPermissionLevel === CommandPermissionLevel?.GameDirectors
                    || player.commandPermissionLevel === CommandPermissionLevel?.Admin
                    || player.commandPermissionLevel === CommandPermissionLevel?.Host
                    || player.commandPermissionLevel === CommandPermissionLevel?.Owner) {
                    return true;
                }
                const s = String(player.commandPermissionLevel).toLowerCase();
                if (s === "gamedirectors" || s === "admin" || s === "host" || s === "owner" || s === "1" || s === "2" || s === "3" || s === "4") {
                    return true;
                }
            }
        } catch {}
        try {
            if (player.hasTag("aaip_op")) return true;
        } catch {}
        return false;
    }

    static isConsoleStick(item) {
        if (!item) return false;
        if (item.typeId === CONSOLE_ITEM_ID) return true;
        if (item.typeId === "minecraft:recovery_compass" && item.nameTag === CONSOLE_STICK_NAME) return true;
        if (item.typeId === "minecraft:stick" && (item.nameTag === LEGACY_CONSOLE_NAME || item.nameTag === CONSOLE_STICK_NAME)) return true;
        return false;
    }

    static createConsoleStick() {
        let stack = null;
        try {
            stack = new ItemStack(CONSOLE_ITEM_ID, 1);
        } catch {
            // Fallback ke item non-craftable (tidak pernah minecraft:stick agar tidak ikut terpakai resep craft!)
            stack = new ItemStack("minecraft:recovery_compass", 1);
        }
        stack.nameTag = CONSOLE_STICK_NAME;
        try { stack.setLore(CONSOLE_STICK_LORE); } catch {}
        return stack;
    }

    static upgradeLegacyConsoleSticks(player) {
        try {
            const c = player.getComponent("minecraft:inventory")?.container;
            if (!c) return false;
            let upgraded = false;
            for (let i = 0; i < c.size; i++) {
                const it = c.getItem(i);
                if (it && it.typeId === "minecraft:stick" && (it.nameTag === LEGACY_CONSOLE_NAME || it.nameTag === CONSOLE_STICK_NAME)) {
                    c.setItem(i, this.createConsoleStick());
                    upgraded = true;
                }
            }
            return upgraded;
        } catch {
            return false;
        }
    }

    static hasConsoleStick(player) {
        try {
            this.upgradeLegacyConsoleSticks(player);
            const c = player.getComponent("minecraft:inventory")?.container;
            if (!c) return false;
            for (let i = 0; i < c.size; i++) {
                if (this.isConsoleStick(c.getItem(i))) return true;
            }
        } catch {}
        return false;
    }

    static stripConsoleStickFromNonOp(player) {
        try {
            const c = player.getComponent("minecraft:inventory")?.container;
            if (!c) return;
            for (let i = 0; i < c.size; i++) {
                if (this.isConsoleStick(c.getItem(i))) {
                    c.setItem(i, undefined);
                }
            }
        } catch {}
    }

    static giveConsoleStick(player, notifyIfExists = true) {
        if (!player?.isValid) return false;
        if (!this.isOperator(player)) {
            player.sendMessage("§c[AAIP] Hanya Operator (OP) yang dapat mengambil AAIP Console!");
            return false;
        }
        if (this.hasConsoleStick(player)) {
            if (notifyIfExists) {
                player.sendMessage("§e[AAIP] §fAAIP Console sudah ada di tasmu. §bJongkok + Klik Kanan §funtuk membuka.");
            }
            return true;
        }
        try {
            const c = player.getComponent("minecraft:inventory")?.container;
            if (!c) return false;
            const stick = this.createConsoleStick();
            const leftover = c.addItem(stick);
            if (leftover) {
                player.sendMessage("§c[AAIP] Tas penuh! Kosongkan 1 slot lalu ketik §e!consoleAAIP§c.");
                return false;
            }
            player.sendMessage("§a[AAIP] §f" + CONSOLE_STICK_NAME + " §fdiberikan! §bJongkok + Klik Kanan §funtuk membuka menu.");
            return true;
        } catch (err) {
            console.warn("[ConsoleManager] giveConsoleStick warn:", err);
            return false;
        }
    }

    static handleConsoleCommand(player) {
        if (!player?.isValid) return false;
        return this.giveConsoleStick(player, true);
    }
}

export default ConsoleManager;
