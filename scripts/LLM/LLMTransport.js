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

    // Cek pergantian stance langsung lewat chat
    if (/\b(mode\s*peace|stance\s*peace|mode\s*damai|pasif)\b/.test(low)) {
        return { action: "chat", stance: "peace", item: "all", duration: 0, reply: "Mode tempur diubah ke PEACE." };
    }
    if (/\b(mode\s*steady|stance\s*steady|mode\s*netral|mode\s*normal)\b/.test(low)) {
        return { action: "chat", stance: "steady", item: "all", duration: 0, reply: "Mode tempur diubah ke STEADY." };
    }
    if (/\b(mode\s*agresif|stance\s*agresif|agresif\s*mode|aggressive)\b/.test(low)) {
        return { action: "chat", stance: "agresif", item: "all", duration: 0, reply: "Mode tempur diubah ke AGRESIF." };
    }
    if (/\b(mode\s*nightmare|stance\s*nightmare|nightmare\s*mode)\b/.test(low)) {
        return { action: "chat", stance: "nightmare", item: "all", duration: 0, reply: "Mode tempur diubah ke NIGHTMARE." };
    }

    if (/\b(kawal|bodyguard|guard\s*me|jaga\s*aku|lindungi|lindungin|protect\s*me)\b/.test(low)) {
        return { action: "bodyguard", item: "all", duration: 600, reply: "Siap, mode bodyguard aktif. Aku kawal dan bantu saat kamu mining atau tebang kayu." };
    }
    if (/\b(ikut|follow|bareng|temenin|temani)\b/.test(low)) {
        return { action: "follow", item: "all", duration: 600, reply: "Oke, aku ikut di dekatmu dan bantu kerja kalau kamu mining atau tebang kayu." };
    }
    if (/\b(sini|kesini|ke\s*sini|tp\s*sini|teleport|come\s*here)\b/.test(low)) {
        return { action: "come", item: "all", duration: 120, reply: "Menuju posisimu sekarang." };
    }
    if (/\b(set\s*home|tandai\s*rumah|simpan\s*home)\b/.test(low)) {
        return { action: "set_home", item: "all", duration: 60, reply: "Titik home disimpan." };
    }
    if (/\b(pulang|balik\s*home|ke\s*rumah|go\s*home|home)\b/.test(low)) {
        return { action: "go_home", item: "all", duration: 240, reply: "Oke, balik ke home." };
    }
    if (/\b(jaga\s*base|guard\s*base|jaga\s*rumah)\b/.test(low)) {
        return { action: "guard_base", item: "all", duration: 360, reply: "Siap berjaga di area base." };
    }
    if (/\b(amankan|ambil\s*barang|jaga\s*loot|loot\s*mati)\b/.test(low)) {
        return { action: "keep_player_loot", item: "all", duration: 300, reply: "Meluncur mengamankan barang drop kamu." };
    }
    if (/\b(afk|diam\s*dulu|tunggu\s*sini|standby|stay|berhenti|stop)\b/.test(low)) {
        return { action: "afk", item: "all", duration: 360, reply: "Oke, aku tunggu di sini." };
    }
    if (/\b(bebas|santai|survival\s*bebas|free|jalan\s*sendiri|mandiri)\b/.test(low)) {
        return { action: "free", item: "all", duration: 360, reply: "Masuk mode survival mandiri." };
    }
    if (/\b(naik\s*ke\s*atas|ke\s*permukaan|surface|keluar\s*gua)\b/.test(low)) {
        return { action: "surface", item: "all", duration: 240, reply: "Naik ke permukaan sekarang." };
    }
    if (/\b(bikin\s*rumah|buat\s*rumah|bangun\s*rumah|shelter)\b/.test(low)) {
        return { action: "build_shelter", item: "all", duration: 240, reply: "Membangun shelter sederhana di sini." };
    }
    if (/\b(bikin\s*tower|bangun\s*tower|menara)\b/.test(low)) {
        return { action: "build_tower", item: "all", duration: 180, reply: "Membangun menara pantau." };
    }
    if (/\b(tebang|kayu|logging|chop|wood|pohon)\b/.test(low)) {
        return { action: "logging", item: "all", duration: 300, reply: "Lanjut tebang kayu di sekitar." };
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
    if (/\b(ambil|fetch)\b.*\b(chest|peti|barrel)\b/.test(low)) {
        return { action: "fetch_chest", item: "all", duration: 180, reply: "Mengambil barang dari chest." };
    }
    if (/\b(kasih|berikan|drop|lempar)\b.*\b(loot|barang|hasil|item|semua)\b/.test(low)) {
        return { action: "drop_loot", item: "all", duration: 120, reply: "Aku drop hasil loot di dekatmu." };
    }

    const structKeywords = [
        ["village", "village"], ["desa", "village"],
        ["stronghold", "stronghold"],
        ["fortress", "fortress"],
        ["bastion", "bastion_remnant"],
        ["ancient city", "ancient_city"],
        ["mansion", "mansion"],
        ["monument", "monument"],
        ["outpost", "pillager_outpost"],
        ["trial", "trial_chambers"]
    ];
    if (/\b(cari|find|temukan|ke)\b/.test(low)) {
        for (const [kw, sid] of structKeywords) {
            if (low.includes(kw)) {
                return { action: "find_structure", item: sid, duration: 360, reply: "Mencari lokasi " + kw + "." };
            }
        }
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
        return { action: "chat", item: "all", duration: 0, reply: botName + " aktif. Ketik !bots atau !hud untuk lihat detail status." };
    }

    return {
        action: "chat",
        item: "all",
        duration: 0,
        reply: "Siap. Coba perintah seperti 'ikut aku', 'kawal aku', 'mining diamond', 'tebang kayu', 'pulang', atau buka !consoleAAIP."
    };
}
