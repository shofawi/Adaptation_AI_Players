/**
 * Offline LLM transport adapter (Beta APIs Local Edition).
 * Does not import @minecraft/server-net so the addon loads cleanly in singleplayer and LAN worlds.
 * Includes a local intent parser for common Indonesian and English chat instructions.
 */

export function isOnlineTransportAvailable() {
    return false;
}

export async function requestProviderCompletion() {
    throw new Error("Offline edition: @minecraft/server-net is disabled.");
}

export function parseOfflineIntent(rawMessage, botName = "Bot") {
    const msg = String(rawMessage || "").trim();
    const low = msg.toLowerCase();

    if (/\b(kawal|bodyguard|jaga\s*aku|lindungi|lindungin|protect\s*me)\b/.test(low)) {
        return { action: "bodyguard", item: "all", duration: 360, reply: "Siap, mode bodyguard aktif." };
    }
    if (/\b(ikut|follow|bareng|temenin|temani)\b/.test(low)) {
        return { action: "follow", item: "all", duration: 360, reply: "Oke, aku ikut di belakangmu." };
    }
    if (/\b(sini|kesini|ke\s*sini|tp\s*sini|teleport|come\s*here)\b/.test(low)) {
        return { action: "come", item: "all", duration: 120, reply: "Menuju posisimu sekarang." };
    }
    if (/\b(pulang|balik\s*home|ke\s*rumah|go\s*home|home)\b/.test(low)) {
        return { action: "go_home", item: "all", duration: 240, reply: "Oke, balik ke home." };
    }
    if (/\b(set\s*home|tandai\s*rumah|simpan\s*home)\b/.test(low)) {
        return { action: "set_home", item: "all", duration: 60, reply: "Titik home disimpan." };
    }
    if (/\b(jaga\s*base|guard\s*base|jaga\s*rumah)\b/.test(low)) {
        return { action: "guard_base", item: "all", duration: 360, reply: "Siap berjaga di area base." };
    }
    if (/\b(afk|diam\s*dulu|tunggu\s*sini|standby|stay)\b/.test(low)) {
        return { action: "afk", item: "all", duration: 360, reply: "Oke, aku tunggu di sini." };
    }
    if (/\b(bebas|santai|survival\s*bebas|free|jalan\s*sendiri)\b/.test(low)) {
        return { action: "free", item: "all", duration: 360, reply: "Masuk mode survival bebas." };
    }
    if (/\b(naik\s*ke\s*atas|ke\s*permukaan|surface|keluar\s*gua)\b/.test(low)) {
        return { action: "surface", item: "all", duration: 240, reply: "Naik ke permukaan sekarang." };
    }
    if (/\b(tebang|kayu|logging|chop|wood)\b/.test(low)) {
        return { action: "logging", item: "all", duration: 240, reply: "Lanjut tebang kayu di sekitar." };
    }
    if (/\b(berburu|buru|hunt|cari\s*makan|daging)\b/.test(low)) {
        return { action: "hunt", item: "all", duration: 240, reply: "Berburu hewan di sekitar." };
    }
    if (/\b(panen|ternak|farm|ladang)\b/.test(low)) {
        return { action: "farm", item: "all", duration: 240, reply: "Mengurus ladang dan ternak." };
    }
    if (/\b(bakar|smelt|masak|furnace)\b/.test(low)) {
        return { action: "smelt_base", item: "all", duration: 240, reply: "Lanjut smelt item di furnace." };
    }
    if (/\b(simpan|masukin|masukkan|taruh|store)\b.*\b(chest|peti|barrel)\b/.test(low)) {
        return { action: "store_chest", item: "all", duration: 180, reply: "Menyimpan barang ke chest." };
    }
    if (/\b(kasih|berikan|drop|lempar)\b.*\b(loot|barang|hasil|item|semua)\b/.test(low)) {
        return { action: "drop_loot", item: "all", duration: 120, reply: "Aku drop hasil loot di dekatmu." };
    }

    const oreMap = [
        ["diamond", "mining_diamond"],
        ["berlian", "mining_diamond"],
        ["iron", "mining_iron"],
        ["besi", "mining_iron"],
        ["gold", "mining_gold"],
        ["emas", "mining_gold"],
        ["coal", "mining_coal"],
        ["batu bara", "mining_coal"],
        ["copper", "mining_copper"],
        ["tembaga", "mining_copper"],
        ["redstone", "mining_redstone"],
        ["lapis", "mining_lapis"],
        ["emerald", "mining_emerald"],
        ["batu", "mining_stone"],
        ["stone", "mining_stone"]
    ];
    if (/\b(mining|tambang|gali|mine)\b/.test(low)) {
        for (const [kw, act] of oreMap) {
            if (low.includes(kw)) {
                return { action: act, item: "all", duration: 300, reply: "Gas mining " + kw + "." };
            }
        }
        return { action: "mining_iron", item: "all", duration: 300, reply: "Lanjut mining iron." };
    }

    const findMatch = low.match(/\b(?:cari|find)\s+([a-z0-9_]+(?:\s+\d{1,3})?)/);
    if (findMatch && findMatch[1]) {
        const q = findMatch[1].trim();
        if (!/^(aku|gue|gw|saya|makan|hewan|mob)$/.test(q)) {
            return { action: "find_item", item: q, duration: 360, reply: "Mencari " + q + " sekarang." };
        }
    }

    if (/\b(status|hp|lokasi|dimana|di\s*mana|posisi|tas|inventory)\b/.test(low)) {
        return { action: "chat", item: "all", duration: 0, reply: botName + " aktif. Pakai !bots atau !hud untuk lihat detail status." };
    }

    return {
        action: "chat",
        item: "all",
        duration: 0,
        reply: "Siap. Ketik perintah seperti 'ikut aku', 'kawal aku', 'mining diamond', 'pulang', atau buka !consoleAAIP."
    };
}
