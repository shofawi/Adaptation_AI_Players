import { world } from "@minecraft/server";
import { dist3 } from "LLM/bot/BotConstants";

const WORLD_MEMORY_PROP = "aaip_world_memory";
const VISITED_GRID_PROP = "aaip_visited_grid";
const CHEST_INDEX_PROP = "aaip_chest_index";
const PLAYER_MEM_PROP = "aaip_player_memory";
const MAX_MEMORY_ENTRIES = 64;
const MAX_VISITED_SECTORS = 180;
const MAX_CHEST_INDEX = 20;
const MAX_BREADCRUMBS = 60;

function shortDim(dimId) {
    const d = String(dimId || "minecraft:overworld").toLowerCase();
    if (d.includes("nether")) return "ne";
    if (d.includes("end")) return "en";
    return "ow";
}

function fullDimLabel(sd) {
    if (sd === "ne") return "Nether";
    if (sd === "en") return "The End";
    return "Overworld";
}

export const SpatialMemory = {
    initSpatialMemory() {
        if (this.spatialMemoryInitialized) return;
        this.spatialMemoryInitialized = true;
        this.spatialMemory = [];
        this.visitedSectors = [];
        this.visitedSectorSet = new Set();
        this.chestIndex = {};
        this.playerMemory = {};
        this.lastSpatialMemorySaveTick = 0;
        this.lastVisitedSaveTick = 0;
        this.lastChestIndexSaveTick = 0;
        this.lastPlayerSightingTick = 0;
        this.lastOpenSkyState = null;
        this.lastOpenSkyPos = null;
        this.breadcrumbsByDim = {};
        this.astarCache = null;

        try {
            const raw = world.getDynamicProperty(WORLD_MEMORY_PROP);
            if (typeof raw === "string" && raw.length > 2) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    this.spatialMemory = parsed.filter((m) => m && typeof m.x === "number" && typeof m.z === "number").slice(-MAX_MEMORY_ENTRIES);
                }
            }
        } catch {}

        try {
            const rawV = world.getDynamicProperty(VISITED_GRID_PROP);
            if (typeof rawV === "string" && rawV.length > 2) {
                const arr = JSON.parse(rawV);
                if (Array.isArray(arr)) {
                    this.visitedSectors = arr.slice(-MAX_VISITED_SECTORS);
                    this.visitedSectorSet = new Set(this.visitedSectors);
                }
            }
        } catch {}

        try {
            const rawC = world.getDynamicProperty(CHEST_INDEX_PROP);
            if (typeof rawC === "string" && rawC.length > 2) {
                const obj = JSON.parse(rawC);
                if (obj && typeof obj === "object") this.chestIndex = obj;
            }
        } catch {}

        try {
            const rawP = world.getDynamicProperty(PLAYER_MEM_PROP);
            if (typeof rawP === "string" && rawP.length > 2) {
                const obj = JSON.parse(rawP);
                if (obj && typeof obj === "object") this.playerMemory = obj;
            }
        } catch {}

        this.pruneDecayedMemories();
    },

    pruneDecayedMemories() {
        if (!Array.isArray(this.spatialMemory)) return;
        let curDay = 0;
        try { curDay = world.getDay(); } catch {}
        const before = this.spatialMemory.length;
        // Auto-decay zona bahaya > 2 hari in-game; POI custom, Portal, Home, & Tambang tetap permanen!
        this.spatialMemory = this.spatialMemory.filter((r) => {
            if (!r) return false;
            if (r.c === "danger" && typeof r.day === "number" && curDay >= r.day && (curDay - r.day) >= 3) {
                return false;
            }
            return true;
        });
        if (this.spatialMemory.length !== before) this.saveSpatialMemory(true);
    },

    saveSpatialMemory(force = false) {
        if (!Array.isArray(this.spatialMemory)) return;
        if (!force && Main.currentTick - (this.lastSpatialMemorySaveTick || 0) < 40) return;
        this.lastSpatialMemorySaveTick = Main.currentTick;
        try {
            let trimmed = this.spatialMemory.slice(-MAX_MEMORY_ENTRIES);
            let payload = JSON.stringify(trimmed);
            while (payload.length > 22000 && trimmed.length > 10) {
                trimmed = trimmed.slice(5);
                payload = JSON.stringify(trimmed);
            }
            world.setDynamicProperty(WORLD_MEMORY_PROP, payload);
        } catch {}
    },

    recordSpatialMemory(category, label, dimId, pos, note = "") {
        if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
        if (!Array.isArray(this.spatialMemory)) this.initSpatialMemory();
        const cat = String(category || "poi").toLowerCase().slice(0, 14);
        const lbl = String(label || "unknown").toLowerCase().replace(/^minecraft:/, "").slice(0, 32);
        const sd = shortDim(dimId);
        const ix = Math.floor(pos.x);
        const iy = Math.floor(Number.isFinite(pos.y) ? pos.y : 64);
        const iz = Math.floor(pos.z);
        const now = Main.currentTick;
        let day = 0;
        try { day = world.getDay(); } catch {}

        // Gabungkan jika titik dengan kategori & label sama sudah ada dalam radius 16 blok
        for (const rec of this.spatialMemory) {
            if (rec.c === cat && rec.l === lbl && rec.d === sd) {
                const d2 = Math.hypot(rec.x - ix, rec.z - iz);
                if (d2 <= 16 && Math.abs((rec.y || iy) - iy) <= 10) {
                    rec.x = Math.round((rec.x + ix) / 2);
                    rec.y = Math.round(((rec.y || iy) + iy) / 2);
                    rec.z = Math.round((rec.z + iz) / 2);
                    rec.t = now;
                    rec.day = day;
                    rec.n = (rec.n || 1) + 1;
                    if (cat === "mine" || cat === "resource") rec.st = "rich";
                    if (note) rec.note = String(note).slice(0, 40);
                    this.saveSpatialMemory(cat === "danger" || cat === "poi");
                    return rec;
                }
            }
        }

        const entry = {
            c: cat,
            l: lbl,
            d: sd,
            x: ix,
            y: iy,
            z: iz,
            t: now,
            day,
            n: 1
        };
        if (cat === "mine" || cat === "resource") entry.st = "rich";
        if (note) entry.note = String(note).slice(0, 40);
        this.spatialMemory.push(entry);

        if (this.spatialMemory.length > MAX_MEMORY_ENTRIES) {
            let dropIdx = this.spatialMemory.findIndex((r) => r.c !== "poi" && r.st === "depleted");
            if (dropIdx < 0) dropIdx = this.spatialMemory.findIndex((r) => r.c !== "poi");
            if (dropIdx < 0) dropIdx = 0;
            this.spatialMemory.splice(dropIdx, 1);
        }
        this.saveSpatialMemory(cat === "danger" || cat === "poi");
        return entry;
    },

    // VEIN DEPLETION TRACKER: tandai tambang habis agar Ahmad tidak bolak-balik ke lubang kosong!
    markMemoryDepleted(dimId, pos, keyword = "") {
        if (!Array.isArray(this.spatialMemory) || !pos) return false;
        const sd = shortDim(dimId);
        const kw = String(keyword || "").toLowerCase().trim();
        let changed = false;
        for (const rec of this.spatialMemory) {
            if (rec.d !== sd || (rec.c !== "mine" && rec.c !== "resource")) continue;
            if (kw && !rec.l.includes(kw)) continue;
            if (Math.hypot(rec.x - pos.x, rec.z - pos.z) <= 18) {
                rec.st = "depleted";
                changed = true;
            }
        }
        if (changed) this.saveSpatialMemory(true);
        return changed;
    },

    findNearestMemory(dimId, pos, category = null, keyword = "", maxDist = 260, skipDepleted = true) {
        if (!Array.isArray(this.spatialMemory) || !pos) return null;
        const sd = shortDim(dimId);
        const kw = String(keyword || "").toLowerCase().replace(/^minecraft:/, "").trim();
        let best = null;
        let bestD = maxDist;
        for (const rec of this.spatialMemory) {
            if (rec.d !== sd) continue;
            if (category && rec.c !== category) continue;
            if (skipDepleted && rec.st === "depleted") continue;
            if (kw && !rec.l.includes(kw) && !(rec.note || "").toLowerCase().includes(kw)) continue;
            const d = Math.hypot(rec.x - pos.x, rec.z - pos.z);
            if (d < bestD) {
                bestD = d;
                best = { ...rec, dist: Math.round(d) };
            }
        }
        return best;
    },

    isNearDangerMemory(dimId, pos, radius = 14, maxAgeTicks = 12000) {
        if (!Array.isArray(this.spatialMemory) || !pos) return null;
        const sd = shortDim(dimId);
        const now = Main.currentTick;
        for (let i = this.spatialMemory.length - 1; i >= 0; i--) {
            const rec = this.spatialMemory[i];
            if (rec.c !== "danger" || rec.d !== sd) continue;
            if (maxAgeTicks > 0 && now >= rec.t && (now - rec.t) > maxAgeTicks) continue;
            if (Math.hypot(rec.x - pos.x, rec.z - pos.z) <= radius && Math.abs((rec.y || pos.y) - pos.y) <= 12) {
                return rec;
            }
        }
        return null;
    },

    // FOG-OF-WAR VISITED GRID (32x32 blok per sektor -> Frontier Exploration!)
    recordVisitedSector(dim, bLoc) {
        if (!dim || !bLoc) return;
        if (!this.visitedSectorSet) this.visitedSectorSet = new Set();
        if (!Array.isArray(this.visitedSectors)) this.visitedSectors = [];
        const key = shortDim(dim.id) + ":" + Math.floor(bLoc.x / 32) + "," + Math.floor(bLoc.z / 32);
        if (this.visitedSectorSet.has(key)) return;
        this.visitedSectorSet.add(key);
        this.visitedSectors.push(key);
        if (this.visitedSectors.length > MAX_VISITED_SECTORS) {
            const old = this.visitedSectors.shift();
            this.visitedSectorSet.delete(old);
        }
        if (Main.currentTick - (this.lastVisitedSaveTick || 0) >= 200) {
            this.lastVisitedSaveTick = Main.currentTick;
            try { world.setDynamicProperty(VISITED_GRID_PROP, JSON.stringify(this.visitedSectors)); } catch {}
        }
    },

    pickUnexploredAngle(dimId, bLoc, fallbackAngle = 0) {
        if (!bLoc || !this.visitedSectorSet) return fallbackAngle;
        const sd = shortDim(dimId);
        const candidates = [];
        for (let i = 0; i < 8; i++) {
            const ang = (i / 8) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
            const px = bLoc.x + Math.cos(ang) * 38;
            const pz = bLoc.z + Math.sin(ang) * 38;
            const key = sd + ":" + Math.floor(px / 32) + "," + Math.floor(pz / 32);
            const visited = this.visitedSectorSet.has(key);
            const danger = !!this.isNearDangerMemory(dimId, { x: px, y: bLoc.y, z: pz }, 18, 8000);
            const score = (visited ? 10 : 0) + (danger ? 25 : 0) + Math.random() * 2;
            candidates.push({ ang, score });
        }
        candidates.sort((a, b) => a.score - b.score);
        return candidates[0]?.ang ?? fallbackAngle;
    },

    // CAVE ENTRANCE / TRANSITION MARKER: otomatis catat mulut gua saat turun dari langit terbuka ke bawah tanah!
    recordCaveEntryIfTransition(dim, bLoc) {
        if (!this.isOnline() || !dim || !bLoc || this.bot.isInWater) return;
        if (Main.currentTick % 30 !== 0) return;
        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        let sky = false;
        try { sky = this.hasOpenSkyAbove(dim, fx, fy, fz, 48); } catch { return; }
        if (sky) {
            this.lastOpenSkyState = true;
            this.lastOpenSkyPos = { x: fx, y: fy, z: fz, dimId: dim.id };
        } else if (this.lastOpenSkyState === true && this.lastOpenSkyPos && this.lastOpenSkyPos.dimId === dim.id) {
            this.lastOpenSkyState = false;
            if (dist3(bLoc, this.lastOpenSkyPos) <= 24 && !this.isPosInSafeZoneOnly(this.lastOpenSkyPos, dim.id)) {
                this.recordSpatialMemory("poi", "cave_entry", dim.id, this.lastOpenSkyPos, "mulut_gua");
            }
        }
    },

    // CHEST INDEX MEMORY: catat isi ringkas setiap chest yang dibuka/disetor agar tahu barang ada di chest mana!
    recordChestInventorySnapshot(dimId, chestPos, container) {
        if (!chestPos || !container) return;
        if (!this.chestIndex || typeof this.chestIndex !== "object") this.chestIndex = {};
        const sd = shortDim(dimId);
        const ix = Math.floor(chestPos.x), iy = Math.floor(chestPos.y), iz = Math.floor(chestPos.z);
        const key = sd + ":" + ix + "," + iy + "," + iz;
        const counts = {};
        try {
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (!it) continue;
                const nm = String(it.typeId || "").replace(/^minecraft:/, "");
                if (!nm) continue;
                counts[nm] = (counts[nm] || 0) + (it.amount || 1);
            }
        } catch {}

        // Simpan 14 item terbanyak di chest ini agar ukuran tetap sangat ringan
        const top = Object.entries(counts)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 14);
        const compactItems = {};
        for (const [k, v] of top) compactItems[k] = v;

        this.chestIndex[key] = { d: sd, x: ix, y: iy, z: iz, t: Main.currentTick, items: compactItems };
        const keys = Object.keys(this.chestIndex);
        if (keys.length > MAX_CHEST_INDEX) {
            keys.sort((a, b) => (this.chestIndex[a]?.t || 0) - (this.chestIndex[b]?.t || 0));
            for (const oldK of keys.slice(0, keys.length - MAX_CHEST_INDEX)) {
                delete this.chestIndex[oldK];
            }
        }
        if (Main.currentTick - (this.lastChestIndexSaveTick || 0) >= 40) {
            this.lastChestIndexSaveTick = Main.currentTick;
            try {
                const payload = JSON.stringify(this.chestIndex);
                if (payload.length <= 16000) world.setDynamicProperty(CHEST_INDEX_PROP, payload);
            } catch {}
        }
    },

    findChestInMemoryForItem(dimId, keyword) {
        if (!this.chestIndex || !keyword) return null;
        const sd = shortDim(dimId);
        const kw = String(keyword).toLowerCase().replace(/^minecraft:/, "").trim();
        let best = null;
        let bestQty = 0;
        for (const rec of Object.values(this.chestIndex)) {
            if (!rec || rec.d !== sd || !rec.items) continue;
            for (const [itemNm, qty] of Object.entries(rec.items)) {
                if (itemNm.toLowerCase().includes(kw) && qty > bestQty) {
                    bestQty = qty;
                    best = { x: rec.x, y: rec.y, z: rec.z, item: itemNm, qty };
                }
            }
        }
        return best;
    },

    getChestIndexSummary(maxItems = 6) {
        if (!this.chestIndex || Object.keys(this.chestIndex).length === 0) return "";
        const totals = {};
        const where = {};
        for (const rec of Object.values(this.chestIndex)) {
            if (!rec?.items) continue;
            for (const [nm, qty] of Object.entries(rec.items)) {
                totals[nm] = (totals[nm] || 0) + qty;
                if (!where[nm] || qty > where[nm].qty) {
                    where[nm] = { qty, pos: "X:" + rec.x + " Y:" + rec.y + " Z:" + rec.z };
                }
            }
        }
        const top = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, maxItems);
        if (top.length === 0) return "";
        return top.map(([nm, tot]) => nm + " x" + tot + " (" + where[nm].pos + ")").join(", ");
    },

    // PLAYER SIGHTING & DEATH MEMORY
    tickRecordPlayerSightings() {
        if (!this.isOnline()) return;
        if (Main.currentTick - (this.lastPlayerSightingTick || 0) < 100) return;
        this.lastPlayerSightingTick = Main.currentTick;
        if (!this.playerMemory || typeof this.playerMemory !== "object") this.playerMemory = {};
        let changed = false;
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || p.name === this.getBotName()) continue;
                const l = p.location;
                this.playerMemory[p.name] = {
                    ...(this.playerMemory[p.name] || {}),
                    lastSeen: { d: shortDim(p.dimension?.id), x: Math.floor(l.x), y: Math.floor(l.y), z: Math.floor(l.z), t: Main.currentTick }
                };
                changed = true;
            }
        } catch {}
        if (changed) {
            try { world.setDynamicProperty(PLAYER_MEM_PROP, JSON.stringify(this.playerMemory)); } catch {}
        }
    },

    recordPlayerDeathMemory(playerName, dimId, pos, cause = "") {
        if (!playerName || !pos) return;
        if (!this.playerMemory || typeof this.playerMemory !== "object") this.playerMemory = {};
        const info = { d: shortDim(dimId), x: Math.floor(pos.x), y: Math.floor(pos.y), z: Math.floor(pos.z), t: Main.currentTick, cause: String(cause || "") };
        this.playerMemory[playerName] = { ...(this.playerMemory[playerName] || {}), lastDeath: info };
        try { world.setDynamicProperty(PLAYER_MEM_PROP, JSON.stringify(this.playerMemory)); } catch {}
        this.recordSpatialMemory("danger", "death_" + playerName.toLowerCase(), dimId, pos, "player_death:" + cause);
    },

    // INTERACTIVE MEMORY: !ingat <nama>, !lupa <nama>, !pergi <nama>
    rememberCustomPoi(name, dimId, pos, player = null) {
        const clean = String(name || "").trim().toLowerCase().replace(/\s+/g, "_").slice(0, 28);
        if (!clean || !pos) return false;
        const rec = this.recordSpatialMemory("poi", clean, dimId, pos, "custom:" + (player?.name || "player"));
        this.saveSpatialMemory(true);
        if (rec) {
            this.sendFeedback("§d🧠 [Memori Disimpan] §5" + this.getBotName() + " §fakan selalu ingat §e" + clean + " §fdi §aX:" + rec.x + " Y:" + rec.y + " Z:" + rec.z + "§f!", player);
            return true;
        }
        return false;
    },

    forgetMemoryByName(name, player = null) {
        const kw = String(name || "").trim().toLowerCase().replace(/\s+/g, "_");
        if (!kw || !Array.isArray(this.spatialMemory)) return false;
        const before = this.spatialMemory.length;
        this.spatialMemory = this.spatialMemory.filter((r) => !r.l.includes(kw));
        const removed = before - this.spatialMemory.length;
        if (removed > 0) {
            this.saveSpatialMemory(true);
            this.sendFeedback("§d🧠 [Memori Dihapus] §fMenghapus §e" + removed + " §fcatatan cocok dengan §c" + kw + "§f.", player);
            return true;
        }
        this.sendFeedback("§7[Memori] Tidak ditemukan catatan dengan nama '" + kw + "'.", player);
        return false;
    },

    goToNamedMemory(name, player = null) {
        if (!this.isOnline()) return false;
        const dim = this.bot.dimension || overworld;
        const kw = String(name || "").trim().toLowerCase().replace(/\s+/g, "_");
        const rec = this.findNearestMemory(dim.id, this.bot.location, null, kw, 5000, false);
        if (!rec) {
            this.sendFeedback("§7[Memori] Ahmad belum ingat lokasi bernama §c" + kw + "§7. Gunakan !ingat " + kw + " dulu!", player);
            return false;
        }
        this.sendFeedback("§d🧭 [Memori Navigasi] §5" + this.getBotName() + " §fmenuju lokasi §e" + rec.l + " §fdi §aX:" + rec.x + " Y:" + rec.y + " Z:" + rec.z + " §7(" + rec.dist + "m)!", player);
        return this.setMode("goto", player, 300, rec.x + " " + rec.z, false, true);
    },

    getSpatialMemorySummary(maxItems = 8) {
        const parts = [];
        if (Array.isArray(this.spatialMemory) && this.spatialMemory.length > 0) {
            const sorted = [...this.spatialMemory].sort((a, b) => (b.t || 0) - (a.t || 0));
            const mines = sorted.filter((r) => (r.c === "mine" || r.c === "resource") && r.st !== "depleted").slice(0, Math.min(4, maxItems));
            const dangers = sorted.filter((r) => r.c === "danger").slice(0, 2);
            const pois = sorted.filter((r) => r.c === "poi").slice(0, 4);
            const fmt = (r) => r.l + "(" + fullDimLabel(r.d) + " X:" + r.x + " Y:" + r.y + " Z:" + r.z + (r.n > 1 ? " " + r.n + "x" : "") + ")";
            if (mines.length > 0) parts.push("Tambang aktif: " + mines.map(fmt).join(", "));
            if (pois.length > 0) parts.push("POI: " + pois.map(fmt).join(", "));
            if (dangers.length > 0) parts.push("Bahaya: " + dangers.map(fmt).join(", "));
        }
        const chestSum = this.getChestIndexSummary(5);
        if (chestSum) parts.push("Isi Chest Base: " + chestSum);
        if (this.playerMemory && Object.keys(this.playerMemory).length > 0) {
            const pLines = [];
            for (const [pn, pm] of Object.entries(this.playerMemory).slice(0, 3)) {
                if (pm?.lastSeen) pLines.push(pn + "@X:" + pm.lastSeen.x + ",Y:" + pm.lastSeen.y + ",Z:" + pm.lastSeen.z);
            }
            if (pLines.length > 0) parts.push("Player terakhir: " + pLines.join(", "));
        }
        const visitedCnt = Array.isArray(this.visitedSectors) ? this.visitedSectors.length : 0;
        if (visitedCnt > 0) parts.push("Sektor dijelajahi: " + visitedCnt);
        return parts.join(" | ") || "belum ada lokasi tersimpan";
    },

    formatSpatialMemoryChatReport() {
        const lines = ["§d[Memori Spasial v2 Ahmad] §7(Sektor dijelajahi: " + (this.visitedSectors?.length || 0) + ", Chest terindeks: " + Object.keys(this.chestIndex || {}).length + ")"];
        if (Array.isArray(this.spatialMemory) && this.spatialMemory.length > 0) {
            const sorted = [...this.spatialMemory].sort((a, b) => (b.t || 0) - (a.t || 0));
            const groups = [
                ["§aTambang Aktif", sorted.filter((r) => (r.c === "mine" || r.c === "resource") && r.st !== "depleted").slice(0, 5)],
                ["§7Tambang Habis", sorted.filter((r) => (r.c === "mine" || r.c === "resource") && r.st === "depleted").slice(0, 3)],
                ["§bPOI & Custom", sorted.filter((r) => r.c === "poi").slice(0, 5)],
                ["§cZona Bahaya", sorted.filter((r) => r.c === "danger").slice(0, 4)]
            ];
            for (const [title, list] of groups) {
                if (list.length === 0) continue;
                lines.push(title + ": §f" + list.map((r) =>
                    r.l + " §7(X:" + r.x + " Y:" + r.y + " Z:" + r.z + (r.n > 1 ? ", " + r.n + "x" : "") + ")"
                ).join("§7, §f"));
            }
        } else {
            lines.push("§7Belum ada lokasi tambang/POI tersimpan. Coba: !ingat <nama>");
        }
        const chestSum = this.getChestIndexSummary(6);
        if (chestSum) lines.push("§6Chest Index: §f" + chestSum);
        return lines.join("\n");
    },

    // BREADCRUMB TRAIL: rekam jalur pijakan aman tiap ~5 blok untuk backtrack gua / pulang cepat!
    recordBreadcrumb(dim, bLoc) {
        if (!this.isOnline() || !dim || !bLoc) return;
        this.recordVisitedSector(dim, bLoc);
        this.recordCaveEntryIfTransition(dim, bLoc);
        if (!this.bot.isOnGround || this.bot.isInWater) return;
        const sd = shortDim(dim.id);
        if (!this.breadcrumbsByDim) this.breadcrumbsByDim = {};
        if (!Array.isArray(this.breadcrumbsByDim[sd])) this.breadcrumbsByDim[sd] = [];
        const trail = this.breadcrumbsByDim[sd];
        const last = trail.length > 0 ? trail[trail.length - 1] : null;
        if (last && Math.hypot(bLoc.x - last.x, bLoc.z - last.z) < 5.0 && Math.abs(bLoc.y - last.y) < 3.0) {
            return;
        }
        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        let sky = false;
        try {
            sky = this.hasOpenSkyAbove(dim, fx, fy, fz, 48);
        } catch {}
        trail.push({ x: fx + 0.5, y: fy, z: fz + 0.5, sky, t: Main.currentTick });
        if (trail.length > MAX_BREADCRUMBS) trail.shift();
    },

    tryBacktrackBreadcrumb(dim, bLoc, wantSky = false) {
        if (!this.isOnline() || !dim || !bLoc || !this.breadcrumbsByDim) return false;
        const sd = shortDim(dim.id);
        const trail = this.breadcrumbsByDim[sd];
        if (!Array.isArray(trail) || trail.length < 2) return false;

        let chosen = null;
        for (let i = trail.length - 1; i >= 0; i--) {
            const pt = trail[i];
            const d = dist3(bLoc, pt);
            if (d < 2.8 || d > 26) continue;
            if (wantSky && pt.sky) {
                chosen = pt;
                break;
            }
            if (!chosen && d >= 3.5 && d <= 16) {
                chosen = pt;
                if (!wantSky) break;
            }
        }
        if (!chosen) return false;
        try {
            const res = this.bot.navigateToLocation(chosen, 1.0);
            if (res && res.isFullPath) return true;
            this.bot.moveToLocation(chosen, { speed: 1.0 });
            if (chosen.y > bLoc.y + 0.4) {
                try { this.bot.jump(); } catch {}
            }
            return true;
        } catch {
            return false;
        }
    },

    // BOUNDED MINI-A* 2.5D PATHFINDING (Ringan: maks 96 node, radius 16 blok, cache 35 tick)
    computeMiniAStarPath(dim, startPos, goalPos, opts = {}) {
        if (!dim || !startPos || !goalPos) return null;
        if (this.isLowPowerMode?.()) return null;

        const sx = Math.floor(startPos.x);
        const sy = Math.floor(startPos.y);
        const sz = Math.floor(startPos.z);
        const gx = Math.floor(goalPos.x);
        const gz = Math.floor(goalPos.z);
        const allowWater = !!opts.allowWater;
        const maxNodes = opts.maxNodes || 96;
        const maxRange = opts.maxRange || 16;

        let lgx = gx, lgz = gz;
        const gdx = gx - sx, gdz = gz - sz;
        const gDist = Math.hypot(gdx, gdz);
        if (gDist < 1.5) return null;
        if (gDist > maxRange) {
            lgx = Math.floor(sx + (gdx / gDist) * maxRange);
            lgz = Math.floor(sz + (gdz / gDist) * maxRange);
        }

        const keyOf = (x, z) => x + "," + z;
        const groundCache = new Map();
        const getWalkY = (x, z, refY) => {
            const ck = x + "," + z + "," + Math.round(refY);
            if (groundCache.has(ck)) return groundCache.get(ck);
            let out = null;
            for (const dy of [0, 1, -1, -2]) {
                const ty = Math.floor(refY) + dy;
                try {
                    const bBelow = dim.getBlock({ x, y: ty - 1, z });
                    const bFeet = dim.getBlock({ x, y: ty, z });
                    const bHead = dim.getBlock({ x, y: ty + 1, z });
                    if (!bBelow || !bFeet || !bHead) continue;
                    const idBelow = (bBelow.typeId || "").toLowerCase();
                    const idFeet = (bFeet.typeId || "").toLowerCase();
                    const idHead = (bHead.typeId || "").toLowerCase();
                    if (idBelow.includes("lava") || idBelow.includes("magma") || idFeet.includes("lava") || idHead.includes("lava")) continue;
                    if (idFeet.includes("fire") || idFeet.includes("cactus") || idFeet.includes("sweet_berry")) continue;
                    const feetWater = this.isWaterBlock(bFeet);
                    const headWater = this.isWaterBlock(bHead);
                    if (!allowWater && (feetWater || headWater)) continue;
                    const solidBelow = this.isSolidGround(bBelow) || (allowWater && this.isWaterBlock(bBelow));
                    if (!solidBelow) continue;
                    if (!feetWater && !this.isPassableBlock(bFeet)) continue;
                    if (!headWater && !this.isPassableBlock(bHead)) continue;
                    const penalty = (this.isFlowingWaterBlock(bFeet) ? 4.5 : 0) + (feetWater ? 2.5 : 0);
                    out = { y: ty, penalty };
                    break;
                } catch {
                    continue;
                }
            }
            groundCache.set(ck, out);
            return out;
        };

        const open = [];
        const openMap = new Map();
        const closed = new Set();
        const startNode = {
            x: sx, y: sy, z: sz,
            g: 0,
            h: Math.hypot(lgx - sx, lgz - sz),
            f: Math.hypot(lgx - sx, lgz - sz),
            parent: null
        };
        open.push(startNode);
        openMap.set(keyOf(sx, sz), startNode);

        let bestNode = startNode;
        let expanded = 0;
        const dirs = [
            [1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0],
            [1, 1, 1.41], [1, -1, 1.41], [-1, 1, 1.41], [-1, -1, 1.41]
        ];
        const dimId = dim.id || "minecraft:overworld";

        while (open.length > 0 && expanded < maxNodes) {
            let bestIdx = 0;
            for (let i = 1; i < open.length; i++) {
                if (open[i].f < open[bestIdx].f) bestIdx = i;
            }
            const cur = open.splice(bestIdx, 1)[0];
            const ck = keyOf(cur.x, cur.z);
            openMap.delete(ck);
            closed.add(ck);
            expanded++;

            if (cur.h < bestNode.h) bestNode = cur;
            if (cur.h <= 1.8) {
                bestNode = cur;
                break;
            }

            for (const [dx, dz, stepCost] of dirs) {
                const nx = cur.x + dx;
                const nz = cur.z + dz;
                if (Math.abs(nx - sx) > maxRange + 2 || Math.abs(nz - sz) > maxRange + 2) continue;
                const nk = keyOf(nx, nz);
                if (closed.has(nk)) continue;

                if (dx !== 0 && dz !== 0) {
                    if (!getWalkY(cur.x + dx, cur.z, cur.y) || !getWalkY(cur.x, cur.z + dz, cur.y)) continue;
                }

                const walk = getWalkY(nx, nz, cur.y);
                if (!walk) continue;

                const dangerExtra = this.isNearDangerMemory(dimId, { x: nx, y: walk.y, z: nz }, 6, 6000) ? 5.0 : 0;
                const climbExtra = walk.y > cur.y ? 0.45 : 0;
                const ng = cur.g + stepCost + walk.penalty + dangerExtra + climbExtra;
                const nh = Math.hypot(lgx - nx, lgz - nz);
                const existing = openMap.get(nk);
                if (!existing) {
                    const node = { x: nx, y: walk.y, z: nz, g: ng, h: nh, f: ng + nh * 1.15, parent: cur };
                    open.push(node);
                    openMap.set(nk, node);
                } else if (ng < existing.g) {
                    existing.y = walk.y;
                    existing.g = ng;
                    existing.f = ng + existing.h * 1.15;
                    existing.parent = cur;
                }
            }
        }

        if (!bestNode || bestNode === startNode || bestNode.h >= startNode.h - 0.8) {
            return null;
        }

        const path = [];
        let p = bestNode;
        while (p && p.parent) {
            path.push({ x: p.x + 0.5, y: p.y, z: p.z + 0.5 });
            p = p.parent;
        }
        path.reverse();
        return path.length > 0 ? path : null;
    },

    tryMiniAStarNavigateStep(dim, bLoc, destX, destZ, refY, speed = 1.0, allowWater = false) {
        if (!this.isOnline() || this.isLowPowerMode?.()) return false;
        const destKey = Math.floor(destX / 2) + "," + Math.floor(destZ / 2) + "," + (allowWater ? 1 : 0);
        const now = Main.currentTick;
        let cache = this.astarCache;

        if (!cache || cache.destKey !== destKey || now - cache.createdTick > 35 || !Array.isArray(cache.path) || cache.path.length === 0) {
            const computed = this.computeMiniAStarPath(dim, bLoc, { x: destX, y: refY, z: destZ }, { allowWater });
            if (!computed || computed.length === 0) {
                this.astarCache = null;
                return false;
            }
            cache = { destKey, createdTick: now, path: computed };
            this.astarCache = cache;
        }

        while (cache.path.length > 1 && Math.hypot(cache.path[0].x - bLoc.x, cache.path[0].z - bLoc.z) < 1.35) {
            cache.path.shift();
        }
        const wp = cache.path[Math.min(1, cache.path.length - 1)] || cache.path[0];
        if (!wp) return false;

        try {
            const res = this.bot.navigateToLocation(wp, speed);
            if (res && res.isFullPath) return true;
            this.bot.moveToLocation(wp, { speed });
            if (wp.y > bLoc.y + 0.35 || this.bot.isInWater) {
                try { this.bot.jump(); } catch {}
            }
            return true;
        } catch {
            return false;
        }
    }
};
