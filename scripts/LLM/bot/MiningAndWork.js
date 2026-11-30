import { BlockVolume, TicksPerSecond } from "@minecraft/server";
import {
    LOG_TO_SAPLING,
    SAPLING_TYPES,
    SOIL_FOR_SAPLING,
    STRUCTURE_SPECS,
    ORE_TARGETS,
    ORE_TARGET_Y,
    MINE_DIRS,
    LOG_TYPES,
    SOFT_OBSTACLES,
    ROCK_OBSTACLES,
    getValidLightBlockTypes,
    dist3
} from "LLM/bot/BotConstants";

export const MiningAndWork = {
    hasExposedSide(dim, pos) {
        const dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
        for (const [dx, dy, dz] of dirs) {
            try {
                const nb = dim.getBlock({ x: pos.x + dx, y: pos.y + dy, z: pos.z + dz });
                if (!nb || nb.isAir || this.isPassableBlock(nb) || this.isWaterBlock(nb) || (nb.typeId || "").includes("leaves")) {
                    return true;
                }
            } catch {}
        }
        return false;
    },

    isLikelyHouseLog(dim, pos) {
        const dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
        for (const [dx, dy, dz] of dirs) {
            try {
                const nb = dim.getBlock({ x: pos.x + dx, y: pos.y + dy, z: pos.z + dz });
                if (!nb) continue;
                const id = nb.typeId || "";
                if (id.includes("_planks") || id.includes("cobblestone") || id.includes("_door")
                    || id.includes("glass") || id.includes("_stairs") || id.includes("bed")
                    || id.includes("chest") || id.includes("crafting_table") || id.includes("furnace")
                    || id.includes("fence") || id.includes("slab") || id.includes("terracotta")) {
                    return true;
                }
            } catch {}
        }
        return false;
    },

    findStandSpotNear(dim, pos, refY) {
        const offsets = [
            [1, 0], [-1, 0], [0, 1], [0, -1],
            [1, 1], [1, -1], [-1, 1], [-1, -1],
            [2, 0], [-2, 0], [0, 2], [0, -2]
        ];
        let best = null;
        let bestScore = Infinity;
        const bLoc = this.bot.location;
        for (const [dx, dz] of offsets) {
            const gx = pos.x + dx;
            const gz = pos.z + dz;
            const gy = this.findGroundY(dim, gx, gz, Math.min(pos.y, refY), false);
            if (gy === null) continue;
            const dy = Math.abs(gy - pos.y);
            const distFromBot = Math.hypot(gx + 0.5 - bLoc.x, gz + 0.5 - bLoc.z);
            const score = dy * 4 + distFromBot;
            if (score < bestScore) {
                bestScore = score;
                best = { x: gx + 0.5, y: gy, z: gz + 0.5 };
            }
        }
        return best;
    },

    findNearestBlock(dim, center, radius, checkFn, allowTallTree = false, includeTypes = null) {
        const cx = Math.floor(center.x);
        const cy = Math.floor(center.y);
        const cz = Math.floor(center.z);
        let bestLoc = null;
        let bestScore = Infinity;
        const scaffoldCount = allowTallTree ? this.countScaffoldBlocks(true) : 0;
        const hasNearbyDirt = allowTallTree && this.pillarBlocks.length === 0 && !this.pillarDescending
            && this.findNearbySurfaceDirt(dim, cx, cy, cz) !== null;
        const canClimbMore = !this.pillarDescending && (scaffoldCount > 0 || hasNearbyDirt);

        // Pastikan ukuran BlockVolume SELALU < 32.768 (batas keras Bedrock engine!)
        // Untuk pohon besar (2x2 Giant Jungle / Mega Spruce): scan hingga +28 blok ke ATAS (31x33x31 = 31.713 < 32.768)!
        const safeRadius = allowTallTree ? Math.min(radius, 15) : Math.min(radius, 17);
        const minDy = allowTallTree ? -4 : (includeTypes ? -10 : -2);
        const maxDy = allowTallTree ? 28 : (includeTypes ? 10 : 4);

        if (Array.isArray(includeTypes) && includeTypes.length > 0) {
            try {
                const minY = Math.max(-60, cy + minDy);
                const maxY = Math.min(315, cy + maxDy);
                const vol = new BlockVolume(
                    { x: cx - safeRadius, y: minY, z: cz - safeRadius },
                    { x: cx + safeRadius, y: maxY, z: cz + safeRadius }
                );
                const found = dim.getBlocks(vol, { includeTypes }, true);
                let checked = 0;
                const isValuableOreScan = !allowTallTree && this.mode !== "mining_stone" && !!ORE_TARGETS[this.mode];
                const onSurfaceDirt = !allowTallTree && !!ORE_TARGETS[this.mode] && !this.isUnderStoneLayer(dim, cx, cy, cz);
                for (const pos of found.getBlockLocationIterator()) {
                    checked++;
                    if (checked > 6000) break;
                    if (this.isBlockBlacklisted(pos)) continue;
                    if (this.noBreakMode || this.isPosProtected(pos, dim?.id)) continue;

                    const dx = pos.x - cx;
                    const dy = pos.y - cy;
                    const dz = pos.z - cz;
                    const horiz = dx * dx + dz * dz;

                    // Saat masih di tanah permukaan: JANGAN incar ore di dalam gua tertutup di bawah kaki (bikin Ahmad mengacak dirt permukaan!)
                    if (onSurfaceDirt && dy < -2 && horiz > 9) continue;

                    const exposed = this.hasExposedSide(dim, pos);
                    if (!exposed) {
                        // Di bawah tanah (Y <= 48), izinkan deteksi ore terkubur dekat (radius 6 blok, ±3 Y) untuk branch strip-mining!
                        if (!(isValuableOreScan && cy <= 48 && horiz <= 36 && Math.abs(dy) <= 3)) continue;
                    }
                    if (!allowTallTree && this.hasAdjacentHazard(dim, pos)) continue;
                    if (allowTallTree && this.isLikelyHouseLog(dim, pos)) continue;

                    // Untuk pohon tinggi (dy > 3): boleh incar jika punya cukup dirt/planks/potensi log->planks ATAU bisa gali dirt di sekitar tanah dulu!
                    if (allowTallTree && dy > 3) {
                        const needBlocks = Math.max(1, dy - 3);
                        const enoughOrCanGather = scaffoldCount >= needBlocks || (hasNearbyDirt && this.pillarBlocks.length === 0);
                        if (horiz > 25 || !canClimbMore || !enoughOrCanGather || this.pillarBlocks.length + needBlocks > 30) continue;
                    }

                    let bottomBonus = 0;
                    let wetTreePenalty = 0;
                    if (allowTallTree) {
                        try {
                            const below = dim.getBlock({ x: pos.x, y: pos.y - 1, z: pos.z });
                            if (!below || !LOG_TYPES.has(below.typeId)) bottomBonus = -18;
                            // SOFT PRIORITY DRY LAND (0% takut air!): pohon di atas air/rawa tetap BOLEH ditebang kalau memang tidak ada pohon darat, tapi kalah skor +220 dari pohon darat kering!
                            if (below && this.isWaterBlock(below)) {
                                wetTreePenalty = 220;
                            } else {
                                const b2 = dim.getBlock({ x: pos.x, y: pos.y - 2, z: pos.z });
                                const b3 = dim.getBlock({ x: pos.x, y: pos.y - 3, z: pos.z });
                                if ((b2 && this.isWaterBlock(b2)) || (b3 && this.isWaterBlock(b3))) {
                                    wetTreePenalty = 220;
                                }
                            }
                            if (this.hasAdjacentLava(dim, pos)) continue;
                        } catch {}
                    }
                    // Wajib selesaikan 1 pohon besar (termasuk 2x2 Jungle/Spruce) sampai habis puncak sebelum pindah ke pohon lain!
                    const onPillar = allowTallTree && this.pillarBlocks.length > 0;
                    const sameTreeBonus = onPillar
                        ? ((horiz <= 20 && dy >= -3) ? (dy >= 0 ? -450 : -360) : ((horiz <= 25 && dy >= -3) ? -180 : 0))
                        : ((allowTallTree && horiz <= 16 && dy >= 0) ? -250 : ((allowTallTree && horiz <= 25 && dy >= 0) ? -90 : 0));
                    // Di bawah tanah: selesaikan 1 urat ore terdekat sampai habis sebelum lanjut strip-mining!
                    const veinBonus = (isValuableOreScan && exposed && horiz <= 16 && Math.abs(dy) <= 3) ? -55 : 0;
                    const highPenalty = (allowTallTree && dy > 2) ? (dy - 2) * 2 : 0;
                    const buriedPenalty = exposed ? 0 : 22;
                    const score = horiz + Math.abs(dy) * 3 + highPenalty + buriedPenalty + wetTreePenalty + sameTreeBonus + bottomBonus + veinBonus;
                    if (score < bestScore) {
                        bestScore = score;
                        bestLoc = { x: pos.x, y: pos.y, z: pos.z };
                    }
                }
                if (bestLoc) {
                    try { return dim.getBlock(bestLoc); } catch {}
                }
                return null;
            } catch (err) {
                console.warn("[RealBotManager] BlockVolume scan fallback:", err?.message || err);
            }
        }

        const r = Math.min(radius, 12);
        for (let dy = -2; dy <= (allowTallTree ? 7 : 3); dy++) {
            for (let dx = -r; dx <= r; dx += 1) {
                for (let dz = -r; dz <= r; dz += 1) {
                    const horiz = dx * dx + dz * dz;
                    if (allowTallTree && dy > 3 && (horiz > 9 || !canClimbMore || scaffoldCount < Math.max(1, dy - 3))) continue;
                    const sameTreeBonus = (allowTallTree && horiz <= 9 && dy >= 0) ? -30 : 0;
                    const score = horiz + Math.max(0, dy) * 8 + Math.abs(dy) * 2 + sameTreeBonus;
                    if (score >= bestScore) continue;
                    const pos = { x: cx + dx, y: cy + dy, z: cz + dz };
                    if (this.isBlockBlacklisted(pos)) continue;
                    try {
                        const b = dim.getBlock(pos);
                        if (!b || !checkFn(b.typeId)) continue;
                        if (!this.hasExposedSide(dim, pos)) continue;
                        if (allowTallTree && this.isLikelyHouseLog(dim, pos)) continue;
                        bestLoc = pos;
                        bestScore = score;
                    } catch {}
                }
            }
        }
        return bestLoc ? dim.getBlock(bestLoc) : null;
    },

    // Cek apakah kolom depan aman digali untuk tangga turun / terowongan strip-mining (bebas lava, air, bedrock, & jurang dalam!)
    isSafeTunnelColumn(dim, x, y, z, goingDown = false) {
        const minCheckY = goingDown ? y - 1 : y;
        const maxCheckY = goingDown ? y + 2 : y + 1;
        const isDanger = (b) => {
            if (!b) return false;
            const id = (b.typeId || "").toLowerCase();
            return id.includes("lava") || this.isWaterBlock(b);
        };
        const isUnbreakable = (b) => {
            if (!b) return false;
            const id = (b.typeId || "").toLowerCase();
            return id === "minecraft:bedrock" || id === "minecraft:barrier"
                || id === "minecraft:reinforced_deepslate" || id === "minecraft:end_portal_frame"
                || id === "minecraft:obsidian" || id === "minecraft:spawner"
                || id.includes("chest") || id.includes("bed") || id.includes("furnace");
        };

        try {
            // Cek isi kolom + atap + 1 blok sekelilingnya agar tidak membobol lava/air!
            for (let cy = minCheckY; cy <= maxCheckY; cy++) {
                const blk = dim.getBlock({ x, y: cy, z });
                if (isDanger(blk) || isUnbreakable(blk)) return false;
                if (this.hasAdjacentHazard(dim, { x, y: cy, z })) return false;
            }
            const topRoof = dim.getBlock({ x, y: maxCheckY + 1, z });
            if (isDanger(topRoof)) return false;

            // Cek lantai di bawah: pastikan tidak jatuh ke jurang > 4 blok atau kolam lava!
            let foundFloor = false;
            const floorStart = goingDown ? y - 2 : y - 1;
            for (let dy = 0; dy <= 4; dy++) {
                const fb = dim.getBlock({ x, y: floorStart - dy, z });
                if (isDanger(fb)) return false;
                if (this.isSolidGround(fb)) {
                    foundFloor = true;
                    break;
                }
            }
            if (!foundFloor) return false;
            return true;
        } catch {
            return false;
        }
    },

    isRockBlock(b) {
        if (!b || b.isAir) return false;
        const id = (b.typeId || "").toLowerCase();
        return ROCK_OBSTACLES.has(id) || id.includes("stone") || id.includes("deepslate") || id.includes("_ore");
    },

    // Cek apakah Ahmad BENAR-BENAR sudah berada di lapisan BATU / bawah tanah (BUKAN di rumput/dirt di bawah pohon!)
    isUnderStoneLayer(dim, fx, fy, fz) {
        if (fy <= 48) return true;
        try {
            const under = dim.getBlock({ x: fx, y: fy - 1, z: fz });
            const standingOnRock = this.isRockBlock(under);

            let hasRockRoof = false;
            for (let dy = 2; dy <= 18; dy++) {
                const rb = dim.getBlock({ x: fx, y: fy + dy, z: fz });
                if (this.isRockBlock(rb)) {
                    hasRockRoof = true;
                    break;
                }
            }

            let stoneWalls = 0;
            for (const [dx, dz] of MINE_DIRS) {
                const w0 = dim.getBlock({ x: fx + dx, y: fy, z: fz + dz });
                const w1 = dim.getBlock({ x: fx + dx, y: fy + 1, z: fz + dz });
                if (this.isRockBlock(w0) || this.isRockBlock(w1)) stoneWalls++;
            }

            if (standingOnRock && (hasRockRoof || stoneWalls >= 2 || fy <= 56)) return true;
            if (hasRockRoof && stoneWalls >= 2) return true;
        } catch {}
        return false;
    },

    // Cek apakah lokasi permukaan kering & aman untuk membuka lubang 1x2 turun ke batu (BUKAN tepi sungai/rawa/pantai!)
    isDryShaftSite(dim, fx, fy, fz, dx, dz) {
        try {
            // 1. Jangan pernah buka lubang tepat di dekat air (radius 3 blok horizontal, Y-2..Y+2)
            for (let ox = -3; ox <= 3; ox++) {
                for (let oz = -3; oz <= 3; oz++) {
                    for (let oy = -2; oy <= 1; oy++) {
                        const wb = dim.getBlock({ x: fx + ox, y: fy + oy, z: fz + oz });
                        if (this.isWaterBlock(wb) || (wb && (wb.typeId || "").includes("lava"))) return false;
                    }
                }
            }
            // 2. Pastikan di bawah kolom 1x2 dalam 10 blok ke bawah ada lapisan batu & bebas air/lava
            let foundRock = false;
            const cols = [[fx, fz], [fx + dx, fz + dz]];
            for (const [cx, cz] of cols) {
                for (let dy = 1; dy <= 10; dy++) {
                    const b = dim.getBlock({ x: cx, y: fy - dy, z: cz });
                    if (this.isWaterBlock(b) || (b && (b.typeId || "").includes("lava"))) return false;
                    if (this.isRockBlock(b)) foundRock = true;
                }
            }
            return foundRock;
        } catch {
            return false;
        }
    },

    // GALI RAPI 1x2 LURUS KE BAWAH SAMPAI KETEMU BATU (persis pemain asli: hanya 2 blok permukaan di daratan KERING, turun 3-5 blok sampai batu!)
    digCleanEntryToStone(dim, bLoc) {
        if (this.getPickaxeTier() < 1) return false;
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);

        // Jika sudah menyentuh lapisan batu / bawah tanah -> selesai fase permukaan!
        if (this.isUnderStoneLayer(dim, fx, fy, fz)) {
            this.surfaceShaftAnchor = null;
            return false;
        }

        // Kunci tepat 1 titik lubang masuk 1x2 di DARATAN KERING (BUKAN tepi sungai!)
        if (!this.surfaceShaftAnchor || Math.hypot(fx - this.surfaceShaftAnchor.x, fz - this.surfaceShaftAnchor.z) > 16) {
            let foundDryDir = null;
            for (let rot = 0; rot < 4; rot++) {
                const idx = (this.mineHeading + rot) % 4;
                const [cdx, cdz] = MINE_DIRS[idx];
                if (this.isDryShaftSite(dim, fx, fy, fz, cdx, cdz)) {
                    this.mineHeading = idx;
                    foundDryDir = [cdx, cdz];
                    break;
                }
            }
            if (!foundDryDir) {
                // Posisi saat ini dekat sungai/rawa/pantai/Zona Aman -> kunci 1 titik tanah kering (cache 12 detik, anti reset tiap 0.5d & anti loop naik-turun!)
                if (this.dryMineTarget) {
                    const dDry = Math.hypot(bLoc.x - (this.dryMineTarget.x + 0.5), bLoc.z - (this.dryMineTarget.z + 0.5));
                    if (dDry <= 2.2 || (Main.currentTick - this.dryMineTarget.setTick > 240)) {
                        this.dryMineTarget = null;
                    }
                }
                if (!this.dryMineTarget) {
                    let bestDry = null;
                    let bestReachable = null;
                    for (let i = 0; i < 8; i++) {
                        const ang = this.roamAngle + i * (Math.PI / 4);
                        for (const step of [8, 12, 16, 5]) {
                            const tx = Math.floor(bLoc.x + Math.cos(ang) * step);
                            const tz = Math.floor(bLoc.z + Math.sin(ang) * step);
                            if (this.isPosProtected({ x: tx, y: fy, z: tz }, dim?.id)) continue;
                            const gy = this.findGroundY(dim, tx, tz, Math.max(fy, 64), false, false);
                            if (gy !== null && gy >= 63 && this.isDryShaftSite(dim, tx, gy, tz, 1, 0)) {
                                const cand = { x: tx, y: gy, z: tz, ang, setTick: Main.currentTick };
                                if (!bestDry) bestDry = cand;
                                try {
                                    const nav = this.bot.navigateToLocation({ x: tx + 0.5, y: gy, z: tz + 0.5 }, 1.0);
                                    if (nav?.isFullPath) { bestReachable = cand; break; }
                                } catch {}
                            }
                        }
                        if (bestReachable) break;
                    }
                    this.dryMineTarget = bestReachable || bestDry;
                }
                if (this.dryMineTarget) {
                    this.roamAngle = this.dryMineTarget.ang;
                    this.lastActionLabel = "find_dry_mine_spot";
                    // Pakai walkTowardPoint agar path tidak di-reset tiap 0.5 detik & otomatis memicu scan pijakan Y1 / bridging naik jika beda ketinggian!
                    this.walkTowardPoint(dim, bLoc, this.dryMineTarget.x + 0.5, this.dryMineTarget.z + 0.5);
                    return true;
                }
                return false;
            }
            this.dryMineTarget = null;
            this.surfaceShaftAnchor = { x: fx, z: fz, dx: foundDryDir[0], dz: foundDryDir[1] };
        }
        const a = this.surfaceShaftAnchor;
        const colA = { x: a.x, z: a.z };
        const colB = { x: a.x + a.dx, z: a.z + a.dz };

        // Pastikan Ahmad berada di dalam footprint 1x2 yang terkunci
        const inA = fx === colA.x && fz === colA.z;
        const inB = fx === colB.x && fz === colB.z;
        if (!inA && !inB) {
            this.lastActionLabel = "goto_mine_entry";
            this.navigateSmart(dim, colA.x + 0.5, colA.z + 0.5, fy, 1.0, false);
            return true;
        }

        const other = inA ? colB : colA;
        this.deepMiningActive = true;
        this.idleTicks = 0;
        this.noBlockTicks = 0;

        // Cek apakah kolom sebelah (other) punya bahaya air/lava
        const isDanger = (b) => b && ((b.typeId || "").toLowerCase().includes("lava") || this.isWaterBlock(b));
        try {
            const oHead = dim.getBlock({ x: other.x, y: fy + 1, z: other.z });
            const oFeet = dim.getBlock({ x: other.x, y: fy, z: other.z });
            const oBelow = dim.getBlock({ x: other.x, y: fy - 1, z: other.z });
            const oBelow2 = dim.getBlock({ x: other.x, y: fy - 2, z: other.z });

            if (isDanger(oHead) || isDanger(oFeet) || isDanger(oBelow) || isDanger(oBelow2)) {
                this.surfaceShaftAnchor = null;
                this.mineHeading = (this.mineHeading + 1) % 4;
                return false;
            }

            // Gali kolom sebelah (1 blok lebih rendah dari kaki saat ini -> aman 1x2, tidak gali tepat di bawah kaki sendiri!)
            for (const targetPos of [
                { x: other.x, y: fy + 1, z: other.z },
                { x: other.x, y: fy, z: other.z },
                { x: other.x, y: fy - 1, z: other.z }
            ]) {
                const blk = dim.getBlock(targetPos);
                if (blk && !blk.isAir && !this.isPassableBlock(blk)) {
                    if (this.startBreakingBlock(dim, targetPos, blk)) {
                        this.lastActionLabel = "dig_to_stone(Y:" + fy + ")";
                        return true;
                    }
                    this.surfaceShaftAnchor = null;
                    this.mineHeading = (this.mineHeading + 1) % 4;
                    return false;
                }
            }

            // Kolom sebelah sudah terbuka 1 blok di bawah -> pastikan lantai aman lalu langkahkan kaki rapi turun 1 blok!
            let floorY = null;
            for (let dy = 2; dy <= 4; dy++) {
                const fb = dim.getBlock({ x: other.x, y: fy - dy, z: other.z });
                if (isDanger(fb)) { this.surfaceShaftAnchor = null; return false; }
                if (this.isSolidGround(fb)) { floorY = fy - dy + 1; break; }
            }
            if (floorY === null) {
                this.surfaceShaftAnchor = null;
                this.mineHeading = (this.mineHeading + 1) % 4;
                return false;
            }

            const dest = { x: other.x + 0.5, y: floorY, z: other.z + 0.5 };
            const posKey = fx + "," + fy + "," + fz;
            if (this.mineStepLastPosKey === posKey) this.mineStepStuckCount++;
            else { this.mineStepLastPosKey = posKey; this.mineStepStuckCount = 0; }

            this.bot.lookAtLocation(dest);
            if (this.mineStepStuckCount >= 3) {
                // Hanya jika benar-benar nyangkut pinggir blok >= 1.5 detik -> dorong/bantu masuk rapi tanpa ngeblink saat jalan normal!
                this.bot.stopMoving();
                this.bot.teleport({ x: other.x + 0.5, y: floorY + 0.05, z: other.z + 0.5 }, { dimension: dim });
                this.mineStepStuckCount = 0;
            } else {
                this.bot.moveToLocation(dest, { speed: 1.0 });
            }
            this.lastActionLabel = "step_to_stone(Y:" + floorY + ")";
            return true;
        } catch {
            return false;
        }
    },

    // TAMBANG BAWAH TANAH PRO: (1) Masuk mulut gua batu KERING jika ada, (2) Turun rapi 1x2 di tanah kering sampai batu, (3) Tangga miring 1x3 lurus di dalam batu ke Y optimal, (4) Branch Strip-Mining 1x2!
    tickDeepOreMining(dim, bLoc, targetMode) {
        const targetY = ORE_TARGET_Y[targetMode];
        if (typeof targetY !== "number") return false;
        if (this.getPickaxeTier() < 1) return false;

        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);

        // Fase 1: Jika masih di permukaan (Y > targetY + 12) dan belum mulai gali, cek mulut gua BATU KERING dalam 12 blok (JANGAN pernah turun ke tepi sungai/air!)
        if (!this.deepMiningActive && !this.surfaceShaftAnchor && fy > targetY + 12 && this.noBlockTicks < 60) {
            let bestCave = null;
            let lowestY = fy - 3;
            for (let i = 0; i < 8; i++) {
                const ang = this.roamAngle + i * (Math.PI / 4);
                for (const step of [10, 6]) {
                    const wx = Math.floor(bLoc.x + Math.cos(ang) * step);
                    const wz = Math.floor(bLoc.z + Math.sin(ang) * step);
                    const gy = this.findGroundY(dim, wx, wz, fy, false, true);
                    if (gy !== null && gy <= lowestY && gy >= fy - 9) {
                        // Wajib benar-benar gua batu kering (ada batu di bawah/dinding atau atap batu, DAN tidak ada air di sekitarnya!)
                        try {
                            const floorB = dim.getBlock({ x: wx, y: gy - 1, z: wz });
                            const wetNearby = this.isWaterBlock(dim.getBlock({ x: wx, y: gy, z: wz }))
                                || this.isWaterBlock(dim.getBlock({ x: wx + 1, y: gy - 1, z: wz }))
                                || this.isWaterBlock(dim.getBlock({ x: wx - 1, y: gy - 1, z: wz }))
                                || this.isWaterBlock(dim.getBlock({ x: wx, y: gy - 1, z: wz + 1 }))
                                || this.isWaterBlock(dim.getBlock({ x: wx, y: gy - 1, z: wz - 1 }));
                            if (!wetNearby && (this.isRockBlock(floorB) || this.isUnderStoneLayer(dim, wx, gy, wz))) {
                                lowestY = gy;
                                bestCave = { wx: wx + 0.5, wz: wz + 0.5, gy, ang };
                            }
                        } catch {}
                    }
                }
            }
            if (bestCave && this.navigateSmart(dim, bestCave.wx, bestCave.wz, bestCave.gy, 1.0, false, true)) {
                this.roamAngle = bestCave.ang;
                this.lastActionLabel = "enter_cave(Y:" + fy + "->" + bestCave.gy + ")";
                return true;
            }
        }

        // Fase 1b: Jika masih di lapisan rumput/dirt permukaan (BELUM kena lapisan batu) -> turun rapi 1x2 di tanah kering sampai ketemu batu!
        if (!this.isUnderStoneLayer(dim, fx, fy, fz) && fy > targetY + 6) {
            if (this.digCleanEntryToStone(dim, bLoc)) return true;
            return false; // Jangan langsung gali parit 4-blok di dirt permukaan kalau belum dapat lokasi kering!
        }
        this.surfaceShaftAnchor = null;

        this.deepMiningActive = true;
        this.idleTicks = 0;
        this.noBlockTicks = 0;
        const goingDown = fy > targetY + 6;
        const tooDeep = fy < Math.max(-57, targetY - 5);

        if (Main.currentTick - this.lastDeepMineAnnounceTick >= 900) {
            this.lastDeepMineAnnounceTick = Main.currentTick;
            const label = targetMode.replace("mining_", "");
            if (goingDown) {
                this.notify("§b[Tambang] §5" + this.getBotName() + " §fmenggali tangga turun menuju §eY:" + targetY + " §7(kini Y:" + fy + ") untuk cari §a" + label + "§f!");
            } else {
                this.notify("§b[Tambang] §5" + this.getBotName() + " §fstrip-mining di §eY:" + fy + " §funtuk cari §a" + label + "§f!");
            }
        }

        // Putar cabang setiap 24 blok strip-mining agar menjangkau area ore baru
        if (!goingDown && this.mineBranchSteps >= 24) {
            this.mineHeading = (this.mineHeading + 1) % 4;
            this.mineBranchSteps = 0;
        }

        // Pilih arah yang aman (bebas lava/air/bedrock/jurang)
        let chosenDir = null;
        for (let rot = 0; rot < 4; rot++) {
            const idx = (this.mineHeading + rot) % 4;
            const [dx, dz] = MINE_DIRS[idx];
            if (this.isSafeTunnelColumn(dim, fx + dx, fy, fz + dz, goingDown && !tooDeep)) {
                this.mineHeading = idx;
                chosenDir = MINE_DIRS[idx];
                break;
            }
        }
        if (!chosenDir) {
            this.mineHeading = (this.mineHeading + 1) % 4;
            this.deepMiningActive = false;
            return false;
        }

        const [dx, dz] = chosenDir;
        const nx = fx + dx;
        const nz = fz + dz;

        // Daftar blok yang harus dibersihkan di langkah depan:
        // - Tangga turun (goingDown): ruang kepala (y+2), wajah (y+1), kaki (y), lalu anak tangga turun (y-1)
        // - Terlalu dalam (tooDeep): naik 1 blok -> (y+2), (y+1)
        // - Strip-mining datar: (y+1) lalu (y)
        const digOrder = goingDown && !tooDeep
            ? [
                { x: nx, y: fy + 2, z: nz },
                { x: nx, y: fy + 1, z: nz },
                { x: nx, y: fy, z: nz },
                { x: nx, y: fy - 1, z: nz }
            ]
            : (tooDeep
                ? [
                    { x: fx, y: fy + 2, z: fz },
                    { x: nx, y: fy + 2, z: nz },
                    { x: nx, y: fy + 1, z: nz }
                ]
                : [
                    { x: nx, y: fy + 1, z: nz },
                    { x: nx, y: fy, z: nz }
                ]);

        for (const p of digOrder) {
            try {
                const blk = dim.getBlock(p);
                if (blk && !blk.isAir && !this.isPassableBlock(blk)) {
                    const okDig = this.startBreakingBlock(dim, p, blk);
                    if (okDig) {
                        this.lastActionLabel = goingDown
                            ? ("stair_down(Y:" + fy + "->" + targetY + ")")
                            : ("strip_mine(Y:" + fy + ")");
                        return true;
                    }
                    // Gagal dig (misal tak bisa dijangkau / hazard baru) -> coba putar arah
                    this.mineHeading = (this.mineHeading + 1) % 4;
                    this.mineBranchSteps = 0;
                    return false;
                }
            } catch {}
        }

        // Semua blok depan sudah terbuka! Pastikan pijakan di bawah destY padat lalu melangkah mantap & lurus!
        const destY = (goingDown && !tooDeep) ? (fy - 1) : (tooDeep ? (fy + 1) : fy);
        try {
            const under = dim.getBlock({ x: nx, y: destY - 1, z: nz });
            if (!this.isSolidGround(under) && this.hasScaffoldBlock()) {
                const sc = this.consumeOneScaffoldBlock();
                if (sc) dim.setBlockType({ x: nx, y: destY - 1, z: nz }, sc);
            }
            const dest = { x: nx + 0.5, y: destY, z: nz + 0.5 };
            const posKey = fx + "," + fy + "," + fz;
            if (this.mineStepLastPosKey === posKey) this.mineStepStuckCount++;
            else { this.mineStepLastPosKey = posKey; this.mineStepStuckCount = 0; }

            this.bot.lookAtLocation(dest);
            if (this.mineStepStuckCount >= 3) {
                // Fallback hanya jika nyangkut sudut hitbox >= 1.5 detik — jalan normal 100% alami tanpa ngeblink!
                this.bot.stopMoving();
                this.bot.teleport({ x: nx + 0.5, y: destY + 0.05, z: nz + 0.5 }, { dimension: dim });
                this.mineStepStuckCount = 0;
                if (!goingDown) this.mineBranchSteps++;
            } else {
                const nav = this.bot.navigateToLocation(dest, 1.0);
                if (!nav?.isFullPath) {
                    this.bot.moveToLocation(dest, { speed: 1.0 });
                }
                if (tooDeep) {
                    this.bot.jump();
                    this.bot.applyKnockback({ x: dx * 0.25, z: dz * 0.25 }, 0.40);
                }
                if (!goingDown && this.mineStepStuckCount === 0) this.mineBranchSteps++;
            }
            this.lastActionLabel = goingDown
                ? ("stair_step(Y:" + destY + "->" + targetY + ")")
                : ("strip_step(Y:" + destY + ")");
            return true;
        } catch {
            return false;
        }
    },

    // NAIK TANGGA KE PERMUKAAN (digStaircaseUp): kunci 1 arah tangga tetap, auto-craft pickaxe darurat, dukung keluar gua basah & jurang beratap langit!
    digStaircaseUp(dim, bLoc, targetX = null, targetZ = null, targetY = null) {
        // Jika belum punya pickaxe saat di gua (misal sedang logging haul loop) -> craft Wooden Pickaxe darurat dari kayu di tas!
        if (this.getPickaxeTier() < 1) {
            if (this.ensurePlanks(5) && this.ensureSticks(2)) {
                if (this.consumeItems((id) => id.endsWith("_planks"), 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                    this.giveItem("minecraft:wooden_pickaxe", 1);
                    console.warn("[RealBotManager] Emergency crafted wooden_pickaxe for staircase ascent!");
                }
            }
        }
        const pickTier = this.getPickaxeTier();
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);
        const openSky = this.hasOpenSkyAbove(dim, fx, fy, fz, 96);
        const needTargetY = typeof targetY === "number" && fy < Math.floor(targetY) - 2;

        if (openSky) {
            // Di bawah langit terbuka: selesai jika sudah setinggi targetY (atau tidak ada targetY & tidak terkurung lubang curam)
            const stuckInPit = (needTargetY && (this.ascentHeading >= 0 || this.travelStuckTicks >= 20 || this.hasTallWallAdjacent(dim, fx, fy, fz)))
                || (targetY === null && fy < 58 && this.isBoxedIn(dim, fx, fy, fz));
            if (!stuckInPit) {
                this.deepMiningActive = false;
                this.ascentHeading = -1;
                this.ascentStuckCount = 0;
                return false;
            }
            // Di lubang/jurang beratap langit: jika mepet tebing & punya blok pijakan, pillar langsung jauh lebih cepat!
            if (this.hasTallWallAdjacent(dim, fx, fy, fz) && this.hasScaffoldBlock() && this.hasExitRimAbove(dim, fx, fy, fz, 12)) {
                if (this.tryPillarUp(dim, false)) {
                    this.deepMiningActive = true;
                    this.lastActionLabel = "stair_pillar(Y:" + fy + ")";
                    return true;
                }
            }
        }

        // Lanjutkan penghancuran blok tangga naik yang sedang berlangsung
        if (this.breakingLoc) {
            try {
                const cur = dim.getBlock(this.breakingLoc);
                const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
                const center = { x: this.breakingLoc.x + 0.5, y: this.breakingLoc.y + 0.5, z: this.breakingLoc.z + 0.5 };
                const elapsed = Main.currentTick - this.breakingStartTick;
                if (!cur || cur.isAir || this.isPassableBlock(cur)) {
                    this.bot.stopBreakingBlock();
                    this.breakingLoc = null;
                    this.breakingTypeId = null;
                } else if (elapsed > 110 || dist3(eyeLoc, center) > 4.8) {
                    this.bot.stopBreakingBlock();
                    this.blacklistBlock(this.breakingLoc, 30);
                    this.breakingLoc = null;
                    this.breakingTypeId = null;
                    this.ascentHeading = ((this.ascentHeading >= 0 ? this.ascentHeading : 0) + 1) % 4;
                } else {
                    this.deepMiningActive = true;
                    this.lastActionLabel = "stair_up(Y:" + fy + ")";
                    this.bot.lookAtBlock(this.breakingLoc);
                    return true;
                }
            } catch {
                this.breakingLoc = null;
                this.breakingTypeId = null;
            }
        }

        this.deepMiningActive = true;
        this.idleTicks = 0;

        // Kunci arah naik SEKALI di awal (JANGAN timpa setiap tick agar tidak ping-pong / looping!)
        if (this.ascentHeading < 0) {
            if (typeof targetX === "number" && typeof targetZ === "number" && Math.hypot(targetX - bLoc.x, targetZ - bLoc.z) > 4) {
                const dxT = targetX - bLoc.x;
                const dzT = targetZ - bLoc.z;
                if (Math.abs(dxT) >= Math.abs(dzT)) this.ascentHeading = dxT >= 0 ? 0 : 2;
                else this.ascentHeading = dzT >= 0 ? 1 : 3;
            } else {
                this.ascentHeading = this.mineHeading % 4;
            }
        }

        const isHardForbidden = (b) => {
            if (!b) return false;
            const id = (b.typeId || "").toLowerCase();
            if (id.includes("lava") || id === "minecraft:bedrock" || id === "minecraft:barrier" || id === "minecraft:obsidian") return true;
            if (pickTier < 1 && !b.isAir && !this.isPassableBlock(b) && !SOFT_OBSTACLES.has(id) && !id.includes("leaves") && !LOG_TYPES.has(id)) return true;
            return false;
        };
        const isUnsafeStrict = (b) => isHardForbidden(b) || this.isWaterBlock(b);

        let chosenDir = null;
        let allowWaterPass = false;
        // Pass 1 (ketat): hindari lava & air; Pass 2 (darurat gua basah): tetap larang lava, izinkan dekat air agar tidak terjebak selamanya!
        for (let pass = 0; pass < 2 && !chosenDir; pass++) {
            const relaxedWater = pass === 1;
            for (let rot = 0; rot < 4; rot++) {
                const idx = (this.ascentHeading + rot) % 4;
                const [dx, dz] = MINE_DIRS[idx];
                const nx = fx + dx;
                const nz = fz + dz;
                try {
                    const c0 = dim.getBlock({ x: fx, y: fy + 2, z: fz });
                    const c1 = dim.getBlock({ x: nx, y: fy + 1, z: nz });
                    const c2 = dim.getBlock({ x: nx, y: fy + 2, z: nz });
                    const c3 = dim.getBlock({ x: nx, y: fy + 3, z: nz });
                    const checkUnsafe = relaxedWater ? isHardForbidden : isUnsafeStrict;
                    if (checkUnsafe(c0) || checkUnsafe(c1) || checkUnsafe(c2) || checkUnsafe(c3)) continue;
                    if (this.isPosProtected({ x: nx, y: fy + 1, z: nz }, dim?.id) || this.isPosProtected({ x: nx, y: fy + 2, z: nz }, dim?.id)) continue;
                    const adjCheck = relaxedWater
                        ? (this.hasAdjacentLava(dim, { x: nx, y: fy + 1, z: nz }) || this.hasAdjacentLava(dim, { x: nx, y: fy + 2, z: nz }))
                        : (this.hasAdjacentHazard(dim, { x: nx, y: fy + 1, z: nz }) || this.hasAdjacentHazard(dim, { x: nx, y: fy + 2, z: nz }));
                    if (adjCheck) continue;
                    // Jika tak punya scaffold, prioritaskan arah yang punya pijakan anak tangga padat!
                    if (!this.hasScaffoldBlock()) {
                        const stepCheck = dim.getBlock({ x: nx, y: fy, z: nz });
                        if (!this.isSolidGround(stepCheck)) continue;
                    }
                    this.ascentHeading = idx;
                    chosenDir = MINE_DIRS[idx];
                    allowWaterPass = relaxedWater;
                    break;
                } catch {}
            }
        }
        if (!chosenDir) {
            this.ascentHeading = (this.ascentHeading + 1) % 4;
            return false;
        }

        const [dx, dz] = chosenDir;
        const nx = fx + dx;
        const nz = fz + dz;

        const digOrder = [
            { x: fx, y: fy + 2, z: fz },
            { x: nx, y: fy + 2, z: nz },
            { x: nx, y: fy + 1, z: nz }
        ];
        for (const p of digOrder) {
            try {
                const blk = dim.getBlock(p);
                if (blk && !blk.isAir && !this.isPassableBlock(blk)) {
                    if (this.startBreakingBlock(dim, p, blk, null, allowWaterPass)) {
                        this.ascentStuckCount = 0;
                        this.lastActionLabel = "stair_up(Y:" + fy + ")";
                        return true;
                    }
                    this.ascentHeading = (this.ascentHeading + 1) % 4;
                    return false;
                }
            } catch {}
        }

        // Semua 3 blok ruang tangga sudah terbuka -> pastikan anak tangga (nx, fy, nz) padat lalu naik mulus 1 blok!
        try {
            const stepPos = { x: nx, y: fy, z: nz };
            const stepBlk = dim.getBlock(stepPos);
            if (!this.isSolidGround(stepBlk)) {
                if (this.hasScaffoldBlock()) {
                    const sc = this.consumeOneScaffoldBlock();
                    if (sc) dim.setBlockType(stepPos, sc);
                } else {
                    // Tidak punya blok pijakan untuk menyeberangi lubang -> putar cari dinding batu padat
                    this.ascentHeading = (this.ascentHeading + 1) % 4;
                    return false;
                }
            }

            const posKey = fx + "," + fy + "," + fz;
            if (this.ascentLastPosKey === posKey) {
                this.ascentStuckCount++;
            } else {
                this.ascentLastPosKey = posKey;
                this.ascentStuckCount = 0;
            }

            const dest = { x: nx + 0.5, y: fy + 1.0, z: nz + 0.5 };
            this.bot.lookAtLocation(dest);

            if (this.ascentStuckCount >= 2) {
                // Sudah 2x gagal loncat karena nyangkut sudut hitbox -> bantu naik rapi tepat ke anak tangga yg sudah terbuka!
                const b1 = dim.getBlock({ x: nx, y: fy + 1, z: nz });
                const b2 = dim.getBlock({ x: nx, y: fy + 2, z: nz });
                if ((!b1 || b1.isAir || this.isPassableBlock(b1)) && (!b2 || b2.isAir || this.isPassableBlock(b2))) {
                    this.bot.stopMoving();
                    this.bot.teleport({ x: nx + 0.5, y: fy + 1.05, z: nz + 0.5 }, { dimension: dim });
                    this.ascentStuckCount = 0;
                    this.lastActionLabel = "stair_up_step(Y:" + (fy + 1) + ")";
                    return true;
                }
                this.ascentHeading = (this.ascentHeading + 1) % 4;
                this.ascentStuckCount = 0;
                return false;
            }

            const nav = this.bot.navigateToLocation(dest, 1.0);
            if (!nav?.isFullPath) {
                this.bot.moveToLocation(dest, { speed: 1.0 });
            }
            this.bot.jump();
            this.bot.applyKnockback({ x: dx * 0.28, z: dz * 0.28 }, 0.42);
            this.lastActionLabel = "stair_up_step(Y:" + fy + ")";
            return true;
        } catch {
            return false;
        }
    },

    tickSurfaceMode(dim, bLoc) {
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);
        const openSky = this.hasOpenSkyAbove(dim, fx, fy, fz, 96);
        if (openSky && !(fy < 58 && this.isBoxedIn(dim, fx, fy, fz))) {
            this.deepMiningActive = false;
            this.ascentHeading = -1;
            this.ascentStuckCount = 0;
            this.notify("§a[Permukaan] §5" + this.getBotName() + " §fsudah naik ke permukaan (Y:" + fy + ")!");
            if (this.planQueue.length > 0) this.advancePlan(true);
            else this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        if (!this.digStaircaseUp(dim, bLoc, this.homeLocation?.x ?? null, this.homeLocation?.z ?? null, this.homeLocation?.y ?? null)) {
            this.roamExplore(bLoc, false, false);
        }
    },

    hasNearbyTorch(dim, center, radius = 8) {
        const cx = Math.floor(center.x);
        const cy = Math.floor(center.y);
        const cz = Math.floor(center.z);
        try {
            const lightTypes = getValidLightBlockTypes();
            const vol = new BlockVolume(
                { x: cx - radius, y: Math.max(-60, cy - 4), z: cz - radius },
                { x: cx + radius, y: Math.min(315, cy + 4), z: cz + radius }
            );
            const found = dim.getBlocks(vol, { includeTypes: lightTypes }, true);
            for (const _ of found.getBlockLocationIterator()) {
                return true;
            }
        } catch {}
        return false;
    },

    canSupportTorchFloor(block) {
        if (!this.isSolidGround(block)) return false;
        const id = (block.typeId || "").toLowerCase();
        // Obor tidak bisa berdiri kuat di atas slab, stairs, leaves, glass, ice, chest, bed, fence, door, rail, carpet
        if (id.includes("slab") || id.includes("stairs") || id.includes("leaves") || id.includes("glass")
            || id.includes("ice") || id.includes("chest") || id.includes("bed") || id.includes("fence")
            || id.includes("door") || id.includes("gate") || id.includes("rail") || id.includes("carpet")
            || id.includes("trapdoor") || id.includes("torch") || id.includes("lantern") || id.includes("scaffolding")) {
            return false;
        }
        return true;
    },

    isReplaceableForTorch(block) {
        if (!block) return false;
        if (block.isAir) return true;
        if (block.isLiquid) return false;
        const id = (block.typeId || "").toLowerCase();
        return id === "minecraft:tallgrass" || id === "minecraft:short_grass" || id === "minecraft:tall_grass"
            || id === "minecraft:fern" || id === "minecraft:snow_layer" || id === "minecraft:glow_lichen"
            || id === "minecraft:moss_carpet" || id === "minecraft:deadbush";
    },

    tryAutoTorch(dim, bLoc) {
        if (!this.isOnline() || this.mode === "afk" || this.bot.isInWater) return false;
        if (this.noBreakMode || this.isPosProtected(bLoc, dim?.id)) return false;
        if (Main.currentTick < (this.nextTorchCheckTick || 0)) return false;

        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);
        if (!this.isDarkAround(dim, fx, fy, fz)) {
            this.nextTorchCheckTick = Main.currentTick + 40;
            return false;
        }

        // Jika belum punya obor -> coba buat 4 obor dulu dari 1 coal/charcoal + 1 stick!
        const hasTorchItem = () => this.countItems((id) => id === "minecraft:torch" || id === "minecraft:soul_torch");
        if (hasTorchItem() < 1) {
            const isCoal = (id) => id === "minecraft:coal" || id === "minecraft:charcoal";
            if (this.countItems(isCoal) >= 1 && this.ensureSticks(1)) {
                if (this.consumeItems(isCoal, 1) && this.consumeItems((id) => id === "minecraft:stick", 1)) {
                    this.giveItem("minecraft:torch", 4);
                    this.notify("§6[Craft] §5" + this.getBotName() + " §fmembuat §e4 Torch §fkarena area gelap!");
                }
            }
        }
        if (hasTorchItem() < 1) {
            this.nextTorchCheckTick = Main.currentTick + 60;
            return false;
        }
        if (this.hasNearbyTorch(dim, bLoc, 8)) {
            this.nextTorchCheckTick = Main.currentTick + 30;
            return false;
        }

        const torchId = this.countItems((id) => id === "minecraft:torch") >= 1 ? "minecraft:torch" : "minecraft:soul_torch";
        // Cek posisi kaki dulu, lalu bawah kaki (saat melompat) dan 4 sisi sekitar agar tetap sukses di medan gua terjal/berlumut!
        const offsets = [
            [0, 0, 0], [0, -1, 0],
            [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
            [1, -1, 0], [-1, -1, 0], [0, -1, 1], [0, -1, -1]
        ];
        for (const [ox, oy, oz] of offsets) {
            const tx = fx + ox;
            const ty = fy + oy;
            const tz = fz + oz;
            const cand = { x: tx, y: ty, z: tz };
            if (this.isPosProtected(cand, dim?.id)) continue;
            try {
                const below = dim.getBlock({ x: tx, y: ty - 1, z: tz });
                const spot = dim.getBlock(cand);
                if (!this.canSupportTorchFloor(below) || !this.isReplaceableForTorch(spot)) continue;
                dim.setBlockType(cand, torchId);
                const placed = dim.getBlock(cand);
                if (placed && placed.typeId === torchId) {
                    this.consumeItems((id) => id === torchId, 1);
                    this.lastTorchTick = Main.currentTick;
                    this.nextTorchCheckTick = Main.currentTick + 40;
                    try { dim.playSound("dig.wood", { x: tx + 0.5, y: ty + 0.5, z: tz + 0.5 }); } catch {}
                    return true;
                }
            } catch {}
        }
        // Belum ketemu pijakan pas (misal lagi lompat di tangga/tebing) -> coba cepat lagi 0.5 detik kemudian
        this.nextTorchCheckTick = Main.currentTick + 10;
        return false;
    },

    recordReplantSpotIfStump(dim, pos, logTypeId) {
        const saplingId = LOG_TO_SAPLING[logTypeId];
        if (!saplingId) return;
        try {
            const below = dim.getBlock({ x: pos.x, y: pos.y - 1, z: pos.z });
            if (below && SOIL_FOR_SAPLING.has(below.typeId)) {
                const key = this.blockKey(pos);
                if (!this.pendingReplantSpots.some((s) => this.blockKey(s) === key)) {
                    this.pendingReplantSpots.push({ x: pos.x, y: pos.y, z: pos.z, saplingId });
                    if (this.pendingReplantSpots.length > 16) this.pendingReplantSpots.shift();
                }
            }
        } catch {}
    },

    findAnySaplingInBag(preferredId = null) {
        if (preferredId && this.countItems((id) => id === preferredId) > 0) return preferredId;
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return null;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && SAPLING_TYPES.has(it.typeId)) return it.typeId;
        }
        return null;
    },

    tryAutoReplant(dim, bLoc) {
        if (!this.isOnline() || this.pendingReplantSpots.length === 0) return false;
        if (Main.currentTick - this.lastReplantTick < 30) return false;
        this.lastReplantTick = Main.currentTick;

        for (let i = 0; i < this.pendingReplantSpots.length; i++) {
            const spot = this.pendingReplantSpots[i];
            if (dist3(bLoc, spot) > 6.5) continue;
            const sapId = this.findAnySaplingInBag(spot.saplingId);
            if (!sapId) return false;
            try {
                const cur = dim.getBlock(spot);
                const below = dim.getBlock({ x: spot.x, y: spot.y - 1, z: spot.z });
                if (cur && (cur.isAir || this.isPassableBlock(cur)) && below && SOIL_FOR_SAPLING.has(below.typeId)) {
                    if (this.consumeItems((id) => id === sapId, 1)) {
                        dim.setBlockType(spot, sapId);
                        try { dim.playSound("dig.grass", { x: spot.x + 0.5, y: spot.y + 0.5, z: spot.z + 0.5 }); } catch {}
                        this.pendingReplantSpots.splice(i, 1);
                        this.notify("§2[Reboisasi] §5" + this.getBotName() + " §fmenanam kembali §a" + sapId.replace("minecraft:", "").replace(/_/g, " ") + "§f!");
                        return true;
                    }
                } else {
                    this.pendingReplantSpots.splice(i, 1);
                }
            } catch {}
        }
        return false;
    },

    tickReplantMode(dim, bLoc) {
        if (this.tryPickupNearbyItem(dim, bLoc)) return;
        const sapId = this.findAnySaplingInBag(null);
        if (!sapId) {
            this.notify("§2[Reboisasi] §5" + this.getBotName() + " §fsudah selesai menanam semua sapling di tas!");
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        if (this.tryAutoReplant(dim, bLoc)) return;

        // Cari tanah terbuka (grass_block/dirt) dalam radius 10 blok yang tidak berdekatan dengan pohon/sapling lain
        const cx = Math.floor(bLoc.x);
        const cy = Math.floor(bLoc.y);
        const cz = Math.floor(bLoc.z);
        let bestSpot = null;
        let bestD = Infinity;
        for (let dx = -8; dx <= 8; dx += 2) {
            for (let dz = -8; dz <= 8; dz += 2) {
                const gy = this.findGroundY(dim, cx + dx, cz + dz, cy, false);
                if (gy === null) continue;
                try {
                    const below = dim.getBlock({ x: cx + dx, y: gy - 1, z: cz + dz });
                    const at = dim.getBlock({ x: cx + dx, y: gy, z: cz + dz });
                    if (!below || !SOIL_FOR_SAPLING.has(below.typeId)) continue;
                    if (!at || (!at.isAir && !this.isPassableBlock(at))) continue;
                    // Cek jarak 3 blok dari sapling/log lain agar rapi
                    let crowded = false;
                    for (let sx = -2; sx <= 2 && !crowded; sx++) {
                        for (let sz = -2; sz <= 2 && !crowded; sz++) {
                            const nb = dim.getBlock({ x: cx + dx + sx, y: gy, z: cz + dz + sz });
                            if (nb && (SAPLING_TYPES.has(nb.typeId) || LOG_TYPES.has(nb.typeId))) crowded = true;
                        }
                    }
                    if (crowded) continue;
                    const d = Math.hypot(dx, dz);
                    if (d < bestD) { bestD = d; bestSpot = { x: cx + dx, y: gy, z: cz + dz }; }
                } catch {}
            }
        }

        if (!bestSpot) {
            this.roamExplore(bLoc, false);
            return;
        }
        const dSpot = dist3(bLoc, { x: bestSpot.x + 0.5, y: bestSpot.y, z: bestSpot.z + 0.5 });
        if (dSpot <= 4.2) {
            if (this.consumeItems((id) => id === sapId, 1)) {
                try {
                    this.bot.lookAtBlock(bestSpot);
                    dim.setBlockType(bestSpot, sapId);
                    dim.playSound("dig.grass", { x: bestSpot.x + 0.5, y: bestSpot.y + 0.5, z: bestSpot.z + 0.5 });
                    this.lastActionLabel = "replant:" + sapId.replace("minecraft:", "");
                } catch {}
            }
        } else if (Main.currentTick - this.lastWorkNavTick >= 25) {
            this.lastWorkNavTick = Main.currentTick;
            this.lastActionLabel = "walk_replant";
            this.navigateSmart(dim, bestSpot.x + 0.5, bestSpot.z + 0.5, bestSpot.y, 1.0, false);
        }
    },

    consumeOneBuildBlock(preferredType = null) {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return null;
        if (preferredType) {
            if (this.consumeItems((id) => id === preferredType, 1)) return preferredType;
            return null;
        }
        // Ubah log -> planks dulu jika planks habis agar bangunan rapi
        const isPlank = (id) => id.endsWith("_planks");
        if (this.countItems(isPlank) === 0 && this.countItems((id) => LOG_TYPES.has(id)) > 0) {
            this.ensurePlanks(4);
        }
        const order = [
            (id) => id.endsWith("_planks"),
            (id) => id === "minecraft:cobblestone" || id === "minecraft:cobbled_deepslate",
            (id) => id === "minecraft:stone" || id === "minecraft:stone_bricks" || id === "minecraft:sandstone",
            (id) => LOG_TYPES.has(id),
            (id) => id === "minecraft:dirt" || id === "minecraft:netherrack"
        ];
        for (const pred of order) {
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && pred(it.typeId)) {
                    const typeId = it.typeId;
                    if (it.amount > 1) { it.amount -= 1; container.setItem(i, it); }
                    else container.setItem(i, undefined);
                    return typeId;
                }
            }
        }
        return null;
    },

    countTotalBuildBlocks() {
        const logs = this.countItems((id) => LOG_TYPES.has(id));
        const others = this.countItems((id) =>
            id.endsWith("_planks") || id === "minecraft:cobblestone" || id === "minecraft:cobbled_deepslate"
            || id === "minecraft:stone" || id === "minecraft:stone_bricks" || id === "minecraft:sandstone"
            || id === "minecraft:dirt" || id === "minecraft:netherrack"
        );
        return others + logs * 4;
    },

    startBuildStructure(kind, player = null) {
        if (!this.isOnline()) return false;
        const dim = this.bot.dimension || overworld;
        const refLoc = (player?.isValid && dist3(player.location, this.bot.location) <= 18) ? player.location : this.bot.location;
        if (this.noBreakMode || this.isPosProtected(refLoc, dim?.id)) {
            this.notify("§c[Zona Aman] Area ini dilindungi, " + this.getBotName() + " tidak boleh membangun/mengubah blok di dalam Zona Aman Rumah!");
            return false;
        }
        const ox = Math.floor(refLoc.x) + 3;
        const oz = Math.floor(refLoc.z) + 2;
        const gy = this.findGroundY(dim, ox, oz, refLoc.y, false);
        const oy = gy !== null ? gy : Math.floor(refLoc.y);

        const queue = [];

        if (kind === "build_portal") {
            const obsCount = this.countItems((id) => id === "minecraft:obsidian");
            if (obsCount < 10) {
                this.notify("§e[Portal] §5" + this.getBotName() + " §fbutuh minimal §d10 Obsidian §funtuk Nether Portal (sekarang punya " + obsCount + ")!");
                return false;
            }
            const fullCorners = obsCount >= 14;
            // Frame 4x5 (x: ox..ox+3, y: oy..oy+4, z: oz)
            for (let y = 0; y < 5; y++) {
                for (let x = 0; x < 4; x++) {
                    const isBorder = y === 0 || y === 4 || x === 0 || x === 3;
                    const isCorner = (x === 0 || x === 3) && (y === 0 || y === 4);
                    if (isBorder) {
                        if (isCorner && !fullCorners) continue;
                        queue.push({ x: ox + x, y: oy + y, z: oz, blockType: "minecraft:obsidian" });
                    } else {
                        queue.push({ x: ox + x, y: oy + y, z: oz, blockType: "__CLEAR_AIR__" });
                    }
                }
            }
            queue.push({ x: ox + 1, y: oy + 1, z: oz, blockType: "__IGNITE_PORTAL__" });
            this.buildName = "Nether Portal";
        } else if (kind === "build_tower") {
            if (this.countTotalBuildBlocks() < 16) {
                this.notify("§e[Bangun] §5" + this.getBotName() + " §fbutuh minimal ~16 blok (planks/cobblestone/log/dirt) untuk membangun Menara!");
                return false;
            }
            // Menara 3x3 tinggi 6 (x: 0..2, z: 0..2, y: 0..5)
            for (let y = 0; y < 6; y++) {
                for (let x = 0; x < 3; x++) {
                    for (let z = 0; z < 3; z++) {
                        const isEdge = x === 0 || x === 2 || z === 0 || z === 2;
                        const isDoor = x === 1 && z === 0 && (y === 0 || y === 1);
                        if (y === 5) {
                            // Parapet atas
                            if ((x === 0 || x === 2) && (z === 0 || z === 2)) {
                                queue.push({ x: ox + x, y: oy + y, z: oz + z, blockType: null });
                            }
                        } else if (y === 4) {
                            // Lantai puncak
                            queue.push({ x: ox + x, y: oy + y, z: oz + z, blockType: null });
                        } else if (isEdge && !isDoor) {
                            queue.push({ x: ox + x, y: oy + y, z: oz + z, blockType: null });
                        }
                    }
                }
            }
            queue.push({ x: ox + 1, y: oy + 5, z: oz + 1, blockType: "__OPTIONAL_TORCH__" });
            this.buildName = "Menara Jaga 3x3";
        } else {
            // build_shelter: Rumah/Shelter 5x5 tinggi 4
            if (this.countTotalBuildBlocks() < 24) {
                this.notify("§e[Bangun] §5" + this.getBotName() + " §fbutuh minimal ~24 blok (planks/cobblestone/log/dirt) untuk membangun Shelter!");
                return false;
            }
            for (let y = 0; y < 4; y++) {
                for (let x = 0; x < 5; x++) {
                    for (let z = 0; z < 5; z++) {
                        const isEdge = x === 0 || x === 4 || z === 0 || z === 4;
                        const isDoor = x === 2 && z === 0 && (y === 0 || y === 1);
                        if (y === 3) {
                            // Atap penuh
                            queue.push({ x: ox + x, y: oy + y, z: oz + z, blockType: null });
                        } else if (isEdge && !isDoor) {
                            queue.push({ x: ox + x, y: oy + y, z: oz + z, blockType: null });
                        }
                    }
                }
            }
            queue.push({ x: ox + 2, y: oy, z: oz + 2, blockType: "__OPTIONAL_TORCH__" });
            this.buildName = "Shelter 5x5";
        }

        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.buildQueue = queue;
        this.buildNavTick = 0;
        this.buildStuckTicks = 0;
        this.mode = "build";
        this.modeExpiresTick = Main.currentTick + 360 * TicksPerSecond;
        this.idleTicks = 0;
        this.lastMovePos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        this.notify("§6[Bangun] §5" + this.getBotName() + " §fmulai membangun §e" + this.buildName + " §fdi X:" + ox + " Y:" + oy + " Z:" + oz + " (" + queue.length + " tahap)!");
        return true;
    },

    tickBuildMode(dim, bLoc) {
        if (!this.buildQueue || this.buildQueue.length === 0) {
            this.notify("§a[Bangun] §5" + this.getBotName() + " §fselesai membangun §e" + (this.buildName || "struktur") + "§f!");
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }

        const step = this.buildQueue[0];
        const targetCenter = { x: step.x + 0.5, y: step.y + 0.5, z: step.z + 0.5 };
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
        const d = dist3(eyeLoc, targetCenter);
        this.lastActionLabel = "build:" + this.buildName + "(" + this.buildQueue.length + ")";

        if (d > 5.2) {
            this.buildStuckTicks += 10;
            if (this.buildStuckTicks >= 80) {
                // Skip blok yang terlalu jauh/tak terjangkau setelah 4 detik
                this.buildQueue.shift();
                this.buildStuckTicks = 0;
                return;
            }
            if (Main.currentTick - this.buildNavTick >= 20) {
                this.buildNavTick = Main.currentTick;
                this.navigateSmart(dim, step.x + 0.5, step.z + 0.5, Math.min(step.y, bLoc.y), 1.0, false);
            }
            return;
        }
        this.buildStuckTicks = 0;

        // Jangan menimbun diri sendiri jika kaki/kepala Ahmad tepat di koordinat blok yang akan ditaruh
        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        if (step.blockType !== "__CLEAR_AIR__" && step.blockType !== "__IGNITE_PORTAL__" && step.blockType !== "__OPTIONAL_TORCH__"
            && fx === step.x && fz === step.z && (fy === step.y || fy + 1 === step.y)) {
            try {
                this.bot.moveToLocation({ x: step.x + 2.2, y: bLoc.y, z: step.z + 0.5 }, { speed: 1.0 });
            } catch {}
            return;
        }

        try {
            this.bot.lookAtBlock(step);
            if (step.blockType === "__CLEAR_AIR__") {
                const cur = dim.getBlock(step);
                if (cur && !cur.isAir && cur.typeId !== "minecraft:portal") {
                    dim.setBlockType(step, "minecraft:air");
                }
                this.buildQueue.shift();
                return;
            }
            if (step.blockType === "__OPTIONAL_TORCH__") {
                if (this.countItems((id) => id === "minecraft:torch") >= 1) {
                    const cur = dim.getBlock(step);
                    if (cur && cur.isAir && this.consumeItems((id) => id === "minecraft:torch", 1)) {
                        dim.setBlockType(step, "minecraft:torch");
                        try { dim.playSound("dig.wood", targetCenter); } catch {}
                    }
                }
                this.buildQueue.shift();
                return;
            }
            if (step.blockType === "__IGNITE_PORTAL__") {
                const hasFlint = this.countItems((id) => id === "minecraft:flint_and_steel") >= 1;
                const hasCharge = this.countItems((id) => id === "minecraft:fire_charge") >= 1;
                if (hasFlint || hasCharge) {
                    if (!hasFlint && hasCharge) this.consumeItems((id) => id === "minecraft:fire_charge", 1);
                    dim.setBlockType(step, "minecraft:fire");
                    try { dim.playSound("fire.ignite", targetCenter); } catch {}
                    this.notify("§5[Portal] §d" + this.getBotName() + " §fmenyalakan §5Nether Portal§f!");
                } else {
                    this.notify("§e[Portal] Rangka Obsidian selesai! Kasih §eFlint & Steel §fatau nyalakan manual untuk mengaktifkan portal.");
                }
                this.buildQueue.shift();
                return;
            }

            const cur = dim.getBlock(step);
            if (cur && !cur.isAir && !this.isPassableBlock(cur)) {
                if (!step.blockType || cur.typeId === step.blockType) {
                    this.buildQueue.shift();
                    return;
                }
            }

            const placedId = this.consumeOneBuildBlock(step.blockType);
            if (!placedId) {
                this.notify("§e[Bangun] Bahan habis saat membangun §e" + this.buildName + " §f(sisa " + this.buildQueue.length + " blok).");
                this.buildQueue = [];
                this.setMode("free", this.targetPlayer, 0, "all", false);
                return;
            }
            dim.setBlockType(step, placedId);
            try {
                dim.playSound(placedId.includes("plank") || placedId.includes("log") ? "dig.wood" : "dig.stone", targetCenter);
            } catch {}
            this.buildQueue.shift();
        } catch (err) {
            console.warn("[RealBotManager] build step warn:", err?.message || err);
            this.buildQueue.shift();
        }
    },

    resolveStructureKey(query) {
        const q = String(query || "village").toLowerCase().trim().replace(/[\s-]+/g, "_");
        if (q.includes("outpost") || q.includes("pillager") || q.includes("menara_pillager")) return "pillager_outpost";
        if (q.includes("monumen") || q.includes("guardian") || q.includes("laut")) return "monument";
        if (q.includes("mansion") || q.includes("woodland") || q.includes("rumah_besar")) return "mansion";
        if (q.includes("ruined") || q.includes("portal")) return "ruined_portal";
        if (q.includes("temple") || q.includes("piramid") || q.includes("pyramid") || q.includes("candi") || q.includes("kuil") || q.includes("witch")) return "temple";
        if (q.includes("ship") || q.includes("kapal") || q.includes("karam")) return "shipwreck";
        if (q.includes("mineshaft") || q.includes("tambang_tua")) return "mineshaft";
        if (q.includes("stronghold") || q.includes("end_portal") || q.includes("benteng_end")) return "stronghold";
        if (q.includes("ancient") || q.includes("warden") || q.includes("kota_kuno")) return "ancient_city";
        if (q.includes("trial") || q.includes("chamber") || q.includes("breeze")) return "trial_chambers";
        if (q.includes("igloo") || q.includes("iglo")) return "igloo";
        if (q.includes("fortress") || q.includes("benteng_nether")) return "fortress";
        if (q.includes("bastion")) return "bastion_remnant";
        return "village";
    },

    startFindStructure(query, player = null) {
        if (!this.isOnline()) return false;
        const key = this.resolveStructureKey(query);
        const spec = STRUCTURE_SPECS[key] || STRUCTURE_SPECS.village;

        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.escapeBreakingLoc = null;
        this.escapeBreakingTypeId = null;
        this.escapeDir = null;
        this.escapePillarCount = 0;
        this.trapStuckTicks = 0;
        this.areaStuckTicks = 0;
        this.boxedTicks = 0;
        this.structureTargetKey = key;
        this.foundStructureLoc = null;
        this.lastStructureScanTick = 0;
        this.scoutAnchor = { x: this.bot.location.x, z: this.bot.location.z };
        this.scoutHeading = Math.floor(Math.random() * 4) * (Math.PI / 2); // arah kompas tegas (Timur/Selatan/Barat/Utara)
        this.scoutLegDist = 320;
        this.scoutTurnCount = 0;
        this.scoutBlockCount = 0;
        this.scoutLastReportTick = Main.currentTick;
        this.travelStuckPos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        this.travelStuckTicks = 0;
        this.targetPlayer = player || this.targetPlayer;
        this.coopTravelPlayer = (player?.isValid && dist3(this.bot.location, player.location) <= 28) ? player : null;
        this.mode = "find_structure";
        this.modeExpiresTick = Main.currentTick + 420 * TicksPerSecond;
        this.idleTicks = 0;
        this.lastMovePos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        this.lastWorkNavTick = 0;

        try {
            if (player?.isValid) player.runCommand("locate structure " + spec.locateId);
            else this.bot.runCommand("locate structure " + spec.locateId);
        } catch {}

        const dirName = this.getCompassLabel(this.scoutHeading);
        this.notify("§b[Struktur] §5" + this.getBotName() + " §fmulai ekspedisi ke arah §e" + dirName + " §fmencari §e" + spec.label + "§f! §7(Atau chat 'Ahmad pergi ke X Z' jika sudah tahu koordinat /locate)");
        return true;
    },

    getCompassLabel(angle) {
        const a = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        if (a < Math.PI * 0.25 || a >= Math.PI * 1.75) return "Timur (+X)";
        if (a < Math.PI * 0.75) return "Selatan (+Z)";
        if (a < Math.PI * 1.25) return "Barat (-X)";
        return "Utara (-Z)";
    },

    getActiveStructureSpec() {
        return STRUCTURE_SPECS[this.structureTargetKey] || STRUCTURE_SPECS.village;
    },

    scanForStructure(dim, bLoc, spec) {
        // 1. Scan semua entitas khas struktur di seluruh chunk yang ter-load (prioritaskan yang bukan di dalam Base rumah sendiri!)
        if (spec.entities && spec.entities.length > 0) {
            try {
                const entSet = new Set(spec.entities);
                let bestE = null;
                let bestD = Infinity;
                for (const e of dim.getEntities()) {
                    if (!e?.isValid || !entSet.has(e.typeId)) continue;
                    // Hindari mengira villager trading di Base sendiri sebagai "Village baru" jika Ahmad sedang mencari di luar!
                    if (this.structureTargetKey === "village" && this.homeLocation
                        && Math.hypot(e.location.x - this.homeLocation.x, e.location.z - this.homeLocation.z) <= 36) {
                        continue;
                    }
                    const d = dist3(bLoc, e.location);
                    if (d < bestD) { bestD = d; bestE = e; }
                }
                if (bestE) {
                    return { x: Math.floor(bestE.location.x), y: Math.floor(bestE.location.y), z: Math.floor(bestE.location.z), via: bestE.typeId.replace("minecraft:", "") };
                }
            } catch {}
        }

        // 2. Scan blok ciri khas struktur pakai BlockVolume (33x25x33 = 27.225 < 32.768!)
        // Untuk struktur permukaan saat terbang tinggi di Happy Ghast, turunkan pusat scan ke permukaan tanah (groundY - 8 .. groundY + 16)!
        if (spec.blocks && spec.blocks.length > 0) {
            try {
                const cx = Math.floor(bLoc.x);
                const cy = Math.floor(bLoc.y);
                const cz = Math.floor(bLoc.z);
                const isUnderground = this.structureTargetKey === "mineshaft" || this.structureTargetKey === "stronghold"
                    || this.structureTargetKey === "ancient_city" || this.structureTargetKey === "trial_chambers";
                let minY = Math.max(-60, cy - 12);
                let maxY = Math.min(315, cy + 12);
                if (!isUnderground && this.getGroundYAt) {
                    const gY = Math.floor(this.getGroundYAt(dim, cx, cz, cy - 18));
                    minY = Math.max(-60, gY - 8);
                    maxY = Math.min(315, minY + 24);
                }
                const vol = new BlockVolume(
                    { x: cx - 16, y: minY, z: cz - 16 },
                    { x: cx + 16, y: maxY, z: cz + 16 }
                );
                const found = dim.getBlocks(vol, { includeTypes: spec.blocks }, true);
                for (const pos of found.getBlockLocationIterator()) {
                    const blk = dim.getBlock(pos);
                    return { x: pos.x, y: pos.y, z: pos.z, via: (blk?.typeId || "blok").replace("minecraft:", "") };
                }
            } catch {}
        }
        return null;
    },

    tickFindStructureMode(dim, bLoc) {
        const spec = STRUCTURE_SPECS[this.structureTargetKey] || STRUCTURE_SPECS.village;
        const isUndergroundTarget = this.structureTargetKey === "mineshaft" || this.structureTargetKey === "stronghold"
            || this.structureTargetKey === "ancient_city" || this.structureTargetKey === "trial_chambers";
        if (!isUndergroundTarget && bLoc.y < 52 && this.digStaircaseUp(dim, bLoc)) {
            return;
        }

        if (!this.foundStructureLoc && Main.currentTick - this.lastStructureScanTick >= 30) {
            this.lastStructureScanTick = Main.currentTick;
            const hit = this.scanForStructure(dim, bLoc, spec);
            if (hit) {
                this.foundStructureLoc = hit;
                this.lastWorkNavTick = 0;
                this.notify("§a[Struktur Ditemukan!] §5" + this.getBotName() + " §fmenemukan §e" + spec.label + " §f(ciri: " + hit.via + ") di §bX:" + hit.x + " Y:" + hit.y + " Z:" + hit.z + "§f!");
            }
        }

        if (this.foundStructureLoc) {
            const t = this.foundStructureLoc;
            const horiz = Math.hypot(bLoc.x - t.x, bLoc.z - t.z);
            this.lastActionLabel = "goto_struct:" + this.structureTargetKey + "(" + Math.round(horiz) + "m)";
            if (horiz <= 8) {
                this.notify("§a[Struktur] §5" + this.getBotName() + " §fsudah sampai di §e" + spec.label + " §f(X:" + t.x + " Y:" + t.y + " Z:" + t.z + ")!");
                this.foundStructureLoc = null;
                this.setMode("afk", this.targetPlayer, 0, "all", false);
                return;
            }
            this.trySmartTravelToward(dim, bLoc, t.x, t.y, t.z, spec.label);
            return;
        }

        // Ekspedisi spiral kotak sejati TANPA CAP (320 -> 320 -> 560 -> 560 -> 800 -> 800 -> 1040..., 0% looping di kotak yang sama!)
        if (!this.scoutAnchor) this.scoutAnchor = { x: bLoc.x, z: bLoc.z };
        const legTraveled = Math.hypot(bLoc.x - this.scoutAnchor.x, bLoc.z - this.scoutAnchor.z);
        if (legTraveled >= (this.scoutLegDist || 320)) {
            this.scoutAnchor = { x: bLoc.x, z: bLoc.z };
            this.scoutHeading = (this.scoutHeading + Math.PI / 2) % (Math.PI * 2);
            this.scoutTurnCount = (this.scoutTurnCount || 0) + 1;
            if (this.scoutTurnCount % 2 === 0) {
                this.scoutLegDist = (this.scoutLegDist || 320) + 240;
            }
            this.notify("§7[Struktur] " + this.getBotName() + " belok ke arah §e" + this.getCompassLabel(this.scoutHeading) + " §7mencari " + spec.label + " (X:" + Math.floor(bLoc.x) + " Z:" + Math.floor(bLoc.z) + ")");
        } else if (Main.currentTick - this.scoutLastReportTick >= 400) {
            this.scoutLastReportTick = Main.currentTick;
            this.notify("§7[Struktur] " + this.getBotName() + " menjelajah ke " + this.getCompassLabel(this.scoutHeading) + " mencari " + spec.label + " (X:" + Math.floor(bLoc.x) + " Z:" + Math.floor(bLoc.z) + ")");
        }

        const wpX = bLoc.x + Math.cos(this.scoutHeading) * (isUndergroundTarget ? 30 : 240);
        const wpZ = bLoc.z + Math.sin(this.scoutHeading) * (isUndergroundTarget ? 30 : 240);
        this.lastActionLabel = "scout:" + this.structureTargetKey + "(" + Math.round(legTraveled) + "/" + (this.scoutLegDist || 320) + "m)";
        const wantsCoopScout = !!(this.coopTravelPlayer?.isValid && dist3(bLoc, this.coopTravelPlayer.location) <= 28);
        if (!isUndergroundTarget && this.startGhastTravelTo(dim, bLoc, wpX, bLoc.y + 18, wpZ, "Cari " + spec.label, null, wantsCoopScout, false)) {
            if (wantsCoopScout) this.coopTravelPlayer = null;
            return;
        }
        const okTravel = this.walkTowardPoint(dim, bLoc, bLoc.x + Math.cos(this.scoutHeading) * 30, bLoc.z + Math.sin(this.scoutHeading) * 30);
        if (!okTravel) {
            this.scoutBlockCount = (this.scoutBlockCount || 0) + 1;
            if (this.scoutBlockCount >= 3) {
                this.scoutBlockCount = 0;
                this.scoutHeading = (this.scoutHeading + Math.PI / 2) % (Math.PI * 2);
                this.scoutAnchor = { x: bLoc.x, z: bLoc.z };
            }
        } else {
            this.scoutBlockCount = 0;
        }
    },

    startGotoCoords(coordStr, player = null) {
        if (!this.isOnline()) return false;
        const rawStr = String(coordStr || "").trim();
        const lower = rawStr.toLowerCase();
        // Cek apakah user menyebut nama Zona Aman yang sudah ditandai (misal "Rumah 1", "Base Utama", "zona")!
        if (Array.isArray(this.safeZones) && this.safeZones.length > 0 && lower) {
            const matchedZone = this.safeZones.find((z) => {
                const zn = String(z.name || "").toLowerCase();
                return zn && (lower === zn || lower.includes(zn) || zn.includes(lower));
            }) || (lower.includes("zona") ? this.safeZones[0] : null);
            if (matchedZone && !/^-?\d+\s+-?\d+/.test(rawStr)) {
                return this.startGotoSafeZone(matchedZone, player);
            }
        }
        const nums = rawStr.match(/-?\d+/g);
        if (!nums || nums.length < 2) {
            this.notify("§e[Goto] Sebutkan koordinat X Z atau nama Zona Aman, misal: 'Ahmad pergi ke -450 230' atau 'Ahmad pergi ke Rumah 1'!");
            return false;
        }
        const gx = parseInt(nums[0], 10);
        const gz = nums.length >= 3 ? parseInt(nums[2], 10) : parseInt(nums[1], 10);
        this.haulConfig = null;
        if (this.milestoneLoop?.active) {
            this.milestoneLoop = null;
            this.saveMilestoneLoop();
        }
        this.doorWaypoint = null;
        this.ghastCooldownUntilTick = 0;
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.gotoTarget = { x: gx, z: gz, label: "X:" + gx + " Z:" + gz };
        this.lastGotoReportTick = Main.currentTick;
        this.targetPlayer = player || this.targetPlayer;
        this.playerCommandActive = true;
        this.playerCommandOwner = player?.name || "Player";
        this.coopTravelPlayer = (player?.isValid && dist3(this.bot.location, player.location) <= 28) ? player : null;
        this.mode = "goto";
        this.modeExpiresTick = Main.currentTick + 600 * TicksPerSecond;
        this.idleTicks = 0;
        this.lastMovePos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        const d = Math.round(Math.hypot(this.bot.location.x - gx, this.bot.location.z - gz));
        this.sendFeedback("§b[Navigasi] §5" + this.getBotName() + " §fberangkat menuju §eX:" + gx + " Z:" + gz + " §7(jarak ~" + d + " blok)!", player);
        return true;
    },

    tickGotoMode(dim, bLoc) {
        if (!this.gotoTarget) {
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        const { x: gx, z: gz, zoneId } = this.gotoTarget;
        const gy = typeof this.gotoTarget.y === "number" ? this.gotoTarget.y : 64;
        const lbl = this.gotoTarget.label || ("X:" + gx + " Z:" + gz);
        const dist = Math.hypot(bLoc.x - gx, bLoc.z - gz);
        const destZone = zoneId ? (this.safeZones || []).find((z) => z.id === zoneId) : null;
        const insideDestZone = !!(destZone && bLoc.x >= destZone.minX && bLoc.x <= destZone.maxX && bLoc.z >= destZone.minZ && bLoc.z <= destZone.maxZ);
        this.lastActionLabel = "goto(" + lbl + ":" + Math.round(dist) + "m)";

        if (dist <= 10 || (insideDestZone && dist <= 16)) {
            this.sendFeedback("§a[Navigasi] §5" + this.getBotName() + " §fsudah sampai di §e" + lbl + " §7(X:" + Math.floor(bLoc.x) + " Y:" + Math.floor(bLoc.y) + " Z:" + Math.floor(bLoc.z) + ")§f!", this.targetPlayer);
            this.gotoTarget = null;
            // Grace period 2 menit agar Auto Pulang Setor tidak langsung menarik Ahmad balik ke Base lama tepat setelah sampai di Zona tujuan!
            this.baseChestsFullUntilTick = Main.currentTick + 120 * TicksPerSecond;
            if (destZone && this.countUsedSlots() >= 22) {
                const sampleIds = this.getSampleItemIdsForStore("all");
                const zChest = this.findChestInSafeZone(dim, destZone, bLoc, sampleIds);
                if (zChest && this.startStoreChest("all", this.targetPlayer, destZone, zChest)) {
                    return;
                }
            }
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }

        if (bLoc.y < 52 && dist > 10 && this.digStaircaseUp(dim, bLoc, gx, gz)) {
            return;
        }

        if (Main.currentTick - this.lastGotoReportTick >= 400) {
            this.lastGotoReportTick = Main.currentTick;
            this.notify("§7[Navigasi] " + this.getBotName() + " menuju " + lbl + " (sisa ~" + Math.round(dist) + " blok, posisi X:" + Math.floor(bLoc.x) + " Z:" + Math.floor(bLoc.z) + ")");
        }

        this.trySmartTravelToward(dim, bLoc, gx, gy, gz, lbl);
    },

    // MODE AUTO-FARM: panen tanaman matang (wheat/carrots/potatoes/beetroot/melon/pumpkin) + tanam ulang otomatis + breed hewan ternak di sekitar!
    tickFarmMode(dim, bLoc) {
        if (this.tryPickupNearbyItem(dim, bLoc)) return;
        this.idleTicks = 0;

        const cx = Math.floor(bLoc.x);
        const cy = Math.floor(bLoc.y);
        const cz = Math.floor(bLoc.z);

        // 1. Cari tanaman matang dalam radius 16 blok (±5 Y -> 33x11x33 = 11.979 < 32.768!)
        const CROP_SPECS = {
            "minecraft:wheat": { maxGrowth: 7, seed: "minecraft:wheat_seeds", drop: "minecraft:wheat", dropCount: 1, extraSeed: 2 },
            "minecraft:carrots": { maxGrowth: 7, seed: "minecraft:carrot", drop: "minecraft:carrot", dropCount: 3, extraSeed: 0 },
            "minecraft:potatoes": { maxGrowth: 7, seed: "minecraft:potato", drop: "minecraft:potato", dropCount: 3, extraSeed: 0 },
            "minecraft:beetroot": { maxGrowth: 3, seed: "minecraft:beetroot_seeds", drop: "minecraft:beetroot", dropCount: 1, extraSeed: 2 },
            "minecraft:melon_block": { maxGrowth: -1, seed: null, drop: "minecraft:melon_slice", dropCount: 5, extraSeed: 0 },
            "minecraft:pumpkin": { maxGrowth: -1, seed: null, drop: "minecraft:pumpkin", dropCount: 1, extraSeed: 0 }
        };
        const cropTypes = Object.keys(CROP_SPECS);
        let bestCrop = null;
        let bestDist = Infinity;

        try {
            const vol = new BlockVolume(
                { x: cx - 16, y: Math.max(-60, cy - 5), z: cz - 16 },
                { x: cx + 16, y: Math.min(315, cy + 5), z: cz + 16 }
            );
            const found = dim.getBlocks(vol, { includeTypes: cropTypes }, true);
            for (const pos of found.getBlockLocationIterator()) {
                if (this.isBlockBlacklisted(pos)) continue;
                try {
                    const blk = dim.getBlock(pos);
                    if (!blk) continue;
                    const spec = CROP_SPECS[blk.typeId];
                    if (!spec) continue;
                    if (spec.maxGrowth >= 0) {
                        const g = blk.permutation?.getState("growth");
                        if (typeof g !== "number" || g < spec.maxGrowth) continue;
                    }
                    const d = dist3(bLoc, { x: pos.x + 0.5, y: pos.y + 0.5, z: pos.z + 0.5 });
                    if (d < bestDist) {
                        bestDist = d;
                        bestCrop = { pos: { x: pos.x, y: pos.y, z: pos.z }, typeId: blk.typeId, spec };
                    }
                } catch {}
            }
        } catch {}

        if (bestCrop) {
            const p = bestCrop.pos;
            const cCenter = { x: p.x + 0.5, y: p.y + 0.5, z: p.z + 0.5 };
            const d = dist3({ x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z }, cCenter);
            this.lastActionLabel = "farm:" + bestCrop.typeId.replace("minecraft:", "");

            if (d <= 4.5) {
                try {
                    this.bot.stopMoving();
                    this.bot.lookAtBlock(p);
                    const spec = bestCrop.spec;
                    if (spec.seed) {
                        // Panen & langsung tanam ulang di farmland (reset ke growth: 0)
                        dim.setBlockType(p, "minecraft:air");
                        dim.setBlockType(p, bestCrop.typeId);
                        this.giveItem(spec.drop, spec.dropCount);
                        if (spec.extraSeed > 0) this.giveItem(spec.seed, spec.extraSeed - 1);
                    } else {
                        dim.setBlockType(p, "minecraft:air");
                        this.giveItem(spec.drop, spec.dropCount);
                    }
                    try { dim.playSound("dig.grass", cCenter); } catch {}
                    this.recordEvent("panen " + bestCrop.typeId.replace("minecraft:", ""));
                } catch {}
                return;
            }

            if (Main.currentTick - this.lastFarmNavTick >= 20) {
                this.lastFarmNavTick = Main.currentTick;
                if (!this.navigateSmart(dim, cCenter.x, cCenter.z, p.y, 1.0, false)) {
                    this.blacklistBlock(p, 30);
                }
            }
            return;
        }

        // 2. Jika tidak ada tanaman matang -> coba BREED hewan ternak di sekitar (sapi/domba/babi/ayam) bila punya pakannya!
        const BREED_SPECS = [
            { type: "minecraft:cow", food: (id) => id === "minecraft:wheat", label: "Sapi" },
            { type: "minecraft:sheep", food: (id) => id === "minecraft:wheat", label: "Domba" },
            { type: "minecraft:pig", food: (id) => id === "minecraft:carrot" || id === "minecraft:potato", label: "Babi" },
            { type: "minecraft:chicken", food: (id) => id === "minecraft:wheat_seeds" || id === "minecraft:beetroot_seeds", label: "Ayam" }
        ];
        try {
            const nearby = dim.getEntities({ location: bLoc, maxDistance: 16 });
            for (const bs of BREED_SPECS) {
                const lastB = this.lastBreedTickBySpecies.get(bs.type) || 0;
                if (Main.currentTick - lastB < 1200) continue; // cooldown 60 detik per spesies
                if (this.countItems(bs.food) < 2) continue;

                const adults = nearby.filter((e) => e?.isValid && e.typeId === bs.type && !e.getComponent("minecraft:is_baby"));
                if (adults.length < 2) continue;

                const targetEnt = adults[0];
                const d = dist3(bLoc, targetEnt.location);
                this.lastActionLabel = "breed:" + bs.label.toLowerCase();
                if (d <= 4.5) {
                    if (this.consumeItems(bs.food, 2)) {
                        this.lastBreedTickBySpecies.set(bs.type, Main.currentTick);
                        try {
                            dim.playSound("random.eat", targetEnt.location);
                            dim.spawnEntity(bs.type, targetEnt.location, { spawnEvent: "minecraft:entity_born" });
                            this.notify("§a[Farm] §5" + this.getBotName() + " §fmemberi makan & mengembangbiakkan §e" + bs.label + "§f!");
                        } catch {}
                    }
                    return;
                }
                if (Main.currentTick - this.lastFarmNavTick >= 20) {
                    this.lastFarmNavTick = Main.currentTick;
                    this.bot.navigateToEntity(targetEnt, 1.0);
                }
                return;
            }
        } catch {}

        // 3. Patroli pelan area ladang sambil menunggu panen
        this.lastActionLabel = "farm_patrol";
        this.roamExplore(bLoc, false, false);
    },

    startRecoverLoot(player = null) {
        if (!this.isOnline()) return false;
        if (!this.lastDeathLoc) {
            player?.sendMessage("§7[Recovery] Tidak ada catatan lokasi kematian terbaru.");
            return false;
        }
        if (Main.currentTick - this.lastDeathLoc.diedTick > 270 * TicksPerSecond) {
            this.lastDeathLoc = null;
            player?.sendMessage("§7[Recovery] Barang di lokasi mati kemungkinan sudah despawn (>4.5 menit).");
            return false;
        }
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.recoverClearTicks = 0;
        this.lastRecoverReportTick = Main.currentTick;
        this.mode = "recover_loot";
        this.modeExpiresTick = Main.currentTick + 270 * TicksPerSecond;
        this.idleTicks = 0;
        this.lastMovePos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        const d = Math.round(Math.hypot(this.bot.location.x - this.lastDeathLoc.x, this.bot.location.z - this.lastDeathLoc.z));
        this.notify("§d[Recovery] §5" + this.getBotName() + " §fberangkat ke lokasi mati §eX:" + this.lastDeathLoc.x + " Y:" + this.lastDeathLoc.y + " Z:" + this.lastDeathLoc.z + " §7(~" + d + " blok) untuk ambil barang!");
        return true;
    },

    tickRecoverLootMode(dim, bLoc) {
        if (!this.lastDeathLoc) {
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        if (Main.currentTick - this.lastDeathLoc.diedTick > 270 * TicksPerSecond) {
            this.notify("§7[Recovery] Waktu ambil barang habis (>4.5 menit), lanjut survival.");
            this.lastDeathLoc = null;
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        if (dim.id !== this.lastDeathLoc.dimId) {
            this.lastDeathLoc = null;
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }

        const dLoc = this.lastDeathLoc;
        const horiz = Math.hypot(bLoc.x - dLoc.x, bLoc.z - dLoc.z);

        // Jika masih jauh (> 10 blok): jalan/berenang kembali menuju titik kematian!
        if (horiz > 10) {
            this.recoverClearTicks = 0;
            this.lastActionLabel = "recover_walk(" + Math.round(horiz) + "m)";
            if (Main.currentTick - this.lastRecoverReportTick >= 400) {
                this.lastRecoverReportTick = Main.currentTick;
                this.notify("§7[Recovery] " + this.getBotName() + " menuju lokasi mati X:" + dLoc.x + " Z:" + dLoc.z + " (sisa ~" + Math.round(horiz) + " blok)");
            }
            this.trySmartTravelToward(dim, bLoc, dLoc.x, dLoc.y ?? 64, dLoc.z, "Loot Mati");
            return;
        }

        // Sudah sampai di sekitar lokasi mati (<= 10 blok): cari & pungut semua item yang masih ada!
        this.lastActionLabel = "recover_pickup";
        try {
            const items = dim.getEntities({ type: "minecraft:item", location: dLoc, maxDistance: 14 });
            let nearest = null;
            let bestD = Infinity;
            for (const it of items) {
                if (!it?.isValid || this.isEntityBlacklisted(it.id)) continue;
                const d = dist3(bLoc, it.location);
                if (d < bestD) { bestD = d; nearest = it; }
            }

            if (nearest) {
                this.recoverClearTicks = 0;
                if (this.pickupTargetId !== nearest.id) {
                    this.pickupTargetId = nearest.id;
                    this.pickupStartTick = Main.currentTick;
                } else if (Main.currentTick - this.pickupStartTick > 90) {
                    this.blacklistEntity(nearest.id, 30);
                    this.pickupTargetId = null;
                    return;
                }
                if (Main.currentTick - this.lastPickupNavTick >= 15) {
                    this.lastPickupNavTick = Main.currentTick;
                    const navRes = this.bot.navigateToLocation(nearest.location, 1.0);
                    if (!navRes?.isFullPath) {
                        this.bot.moveToLocation(nearest.location, { speed: 1.0 });
                    }
                }
                this.lastArmorTick = 0;
                this.lastOffhandTick = 0;
                return;
            }
        } catch {}

        // Tidak ada lagi item jatuh di sekitar lokasi mati (tunggu 2 detik memastikan semua terpungut)
        this.recoverClearTicks += 10;
        if (this.recoverClearTicks >= 40) {
            this.lastArmorTick = 0;
            this.lastOffhandTick = 0;
            this.tryAutoEquipArmor();
            this.tryAutoEquipOffhand();
            this.notify("§a[Recovery] §5" + this.getBotName() + " §fselesai mengambil barang di lokasi mati (Tas: " + this.getInventorySummary() + ")!");
            this.recordEvent("ambil barang dari lokasi mati");
            this.lastDeathLoc = null;
            this.deathStreak = 0;
            this.setMode("free", this.targetPlayer, 0, "all", false);
        }
    },

    workOnBlock(dim, checkFn, toolKeywords, searchRadius = 16, onlyGroundReachable = false, includeTypes = null) {
        try { if (this.bot.isInWater) this.bot.jump(); } catch {}
        const bLoc = this.bot.location;
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };

        if (this.breakingLoc) {
            try {
                const cur = dim.getBlock(this.breakingLoc);
                const centerLoc = { x: this.breakingLoc.x + 0.5, y: this.breakingLoc.y + 0.5, z: this.breakingLoc.z + 0.5 };
                const elapsed = Main.currentTick - this.breakingStartTick;
                const stillSame = cur && !cur.isAir && (this.breakingTypeId ? cur.typeId === this.breakingTypeId : checkFn(cur.typeId));
                if (!stillSame) {
                    const finishedLoc = this.breakingLoc;
                    const finishedType = this.breakingTypeId;
                    this.bot.stopBreakingBlock();
                    this.breakingLoc = null;
                    this.breakingTypeId = null;
                    if (finishedLoc && this.pillarBlocks.length > 0) {
                        this.pillarBlocks = this.pillarBlocks.filter((p) => !(p.x === finishedLoc.x && p.y === finishedLoc.y && p.z === finishedLoc.z));
                    }
                    if (finishedLoc && finishedType && LOG_TYPES.has(finishedType)) {
                        this.recordReplantSpotIfStump(dim, finishedLoc, finishedType);
                    }
                    if (finishedLoc && finishedType && typeof this.recordSpatialMemory === "function") {
                        const ftLow = finishedType.toLowerCase();
                        if (ftLow.includes("_ore") || ftLow.includes("raw_") || ftLow.includes("ancient_debris")
                            || ftLow.includes("obsidian") || ftLow.includes("amethyst") || ftLow.includes("glowstone")
                            || ftLow.includes("spawner")) {
                            const cleanLbl = ftLow.replace(/^minecraft:/, "").replace(/^deepslate_/, "").replace(/_ore$/, "");
                            this.recordSpatialMemory("mine", cleanLbl, dim?.id || "minecraft:overworld", finishedLoc, "Y:" + finishedLoc.y);
                            this.recordSubsystemSuccess?.("mining");
                        }
                    }
                    if (this.pillarBlocks.length === 0) {
                        this.lastPickupNavTick = 0;
                        this.tryPickupNearbyItem(dim, bLoc);
                    }
                } else if (elapsed > 110) {
                    this.bot.stopBreakingBlock();
                    this.blacklistBlock(this.breakingLoc, 40);
                    this.breakingLoc = null;
                    this.breakingTypeId = null;
                } else if (dist3(eyeLoc, centerLoc) <= 4.8) {
                    this.lastActionLabel = "break:" + cur.typeId.replace("minecraft:", "");
                    this.bot.lookAtBlock(this.breakingLoc);
                    return true;
                } else {
                    this.bot.stopBreakingBlock();
                    this.blacklistBlock(this.breakingLoc, 20);
                    this.breakingLoc = null;
                    this.breakingTypeId = null;
                }
            } catch {
                this.breakingLoc = null;
                this.breakingTypeId = null;
            }
        }

        // Pungut drop kayu/batu/ore yang jatuh di dekat kita dulu!
        if (this.tryPickupNearbyItem(dim, bLoc)) return true;

        const effectiveRadius = this.isLowPowerMode?.() ? Math.min(searchRadius, 9) : searchRadius;
        const block = this.findNearestBlock(dim, bLoc, effectiveRadius, checkFn, onlyGroundReachable, includeTypes);
        if (!block) {
            if (this.pillarBlocks.length > 0 && this.cleanupPillar(dim)) return true;
            this.noBlockTicks += 10;
            return false;
        }
        this.noBlockTicks = 0;

        const targetLoc = block.location;
        const blockCenter = { x: targetLoc.x + 0.5, y: targetLoc.y + 0.5, z: targetLoc.z + 0.5 };
        const eyeDist = dist3(eyeLoc, blockCenter);
        const horizDist = Math.hypot(bLoc.x - blockCenter.x, bLoc.z - blockCenter.z);

        if (eyeDist <= 4.5) {
            // Jika ada air mengalir atau lava tepat di antara mata dan target batu/ore -> skip blok ini agar tidak dihajar menembus air!
            if (!onlyGroundReachable) {
                try {
                    const ux = (blockCenter.x - eyeLoc.x) / (eyeDist || 1);
                    const uy = (blockCenter.y - eyeLoc.y) / (eyeDist || 1);
                    const uz = (blockCenter.z - eyeLoc.z) / (eyeDist || 1);
                    const liqHit = dim.getBlockFromRay(eyeLoc, { x: ux, y: uy, z: uz }, {
                        maxDistance: eyeDist,
                        includePassableBlocks: false,
                        includeLiquidBlocks: true
                    });
                    if (liqHit?.block && (this.isFlowingWaterBlock(liqHit.block) || (liqHit.block.typeId || "").includes("lava"))) {
                        this.blacklistBlock(targetLoc, 30);
                        return false;
                    }
                } catch {}
            }
            // Cek apakah pandangan ke target terhalang dirt/gravel/sand/leaves/stone -> HANCURKAN PENGHALANG DULU!
            const obstacle = this.findLineOfSightObstacle(dim, eyeLoc, targetLoc);
            if (obstacle) {
                if (this.startBreakingBlock(dim, obstacle.location, obstacle)) {
                    return true;
                }
            }
            return this.startBreakingBlock(dim, targetLoc, block, toolKeywords);
        }

        // Jika sedang dalam fase turun pillar (habis bahan / selesai puncak) -> SELESAIKAN turun sampai tanah (pillarBlocks === 0), JANGAN naik lagi!
        if (this.pillarDescending && this.pillarBlocks.length > 0) {
            if (this.cleanupPillar(dim)) return true;
        }
        if (this.pillarBlocks.length === 0) {
            this.pillarDescending = false;
        }

        // Jika sudah dekat di bawah batang tinggi (termasuk 2x2 Jungle/Spruce/Acacia miring) & di luar jangkauan mata -> CARI BEKAL DIRT DULU / AUTO PILLAR KE ATAS (bisa bikin planks darurat di atas!)
        if (horizDist <= 4.5 && targetLoc.y > bLoc.y + 1.8 && eyeDist > 4.5) {
            const needBlocks = Math.max(1, Math.ceil(targetLoc.y - (bLoc.y + 3.5)));
            if (onlyGroundReachable && !this.bot.isInWater && !this.pillarDescending && this.pillarBlocks.length + needBlocks <= 30) {
                // Jika masih di tanah & bahan pijakan (dirt/cobble/planks siap pakai) kurang -> gali beberapa blok dirt permukaan aman dulu sebelum naik!
                if (this.pillarBlocks.length === 0 && this.countScaffoldBlocks(false) < Math.min(20, needBlocks + 2)) {
                    const fxG = Math.floor(bLoc.x), fyG = Math.floor(bLoc.y), fzG = Math.floor(bLoc.z);
                    const dirtHit = this.findNearbySurfaceDirt(dim, fxG, fyG, fzG);
                    if (dirtHit) {
                        if (this.startBreakingBlock(dim, dirtHit.pos, dirtHit.blk)) {
                            this.lastActionLabel = "gather_scaffold(" + this.countScaffoldBlocks(false) + "/" + Math.min(20, needBlocks + 2) + ")";
                            return true;
                        }
                    }
                }
                // Jika sudah cukup bahan (termasuk opsi darurat ubah 1 log -> 4 planks saat di atas!) -> langsung pillar naik!
                if (this.countScaffoldBlocks(true) >= needBlocks) {
                    // Jika tepat di atas kepala (fy+2) ada batang kayu -> hancurkan dulu agar bisa pillar naik!
                    try {
                        const overPos = { x: Math.floor(bLoc.x), y: Math.floor(bLoc.y) + 2, z: Math.floor(bLoc.z) };
                        const overBlk = dim.getBlock(overPos);
                        if (overBlk && LOG_TYPES.has(overBlk.typeId)) {
                            if (this.startBreakingBlock(dim, overPos, overBlk, toolKeywords)) return true;
                        }
                    } catch {}
                    if (Main.currentTick - this.lastPillarTick < 8) return true; // tunggu cooldown pillar selesai, JANGAN blacklist kayunya!
                    if (this.tryPillarUp(dim, true)) {
                        this.lastActionLabel = "pillar_up(" + this.pillarBlocks.length + ")";
                        return true;
                    }
                }
            }
            // Bahan tetap tidak cukup (0 dirt & 0 log) / mentok batas tinggi -> blacklist batang atas ini & turun rapi sampai tanah (ANTI LOOPING!)
            this.blacklistBlock(targetLoc, 60);
            if (this.pillarBlocks.length > 0) {
                this.pillarDescending = true;
                if (this.cleanupPillar(dim)) return true;
            }
            return false;
        }

        // Untuk cabang/batang atas saat sudah di atas pillar -> geser/bridge 1 blok KARDINAL (JANGAN diagonal agar tidak jatuh!)
        if (onlyGroundReachable && !this.bot.isInWater && !this.pillarDescending && this.pillarBlocks.length > 0 && horizDist > 2.4 && horizDist <= 5.5 && targetLoc.y >= bLoc.y - 1.5) {
            const fx = Math.floor(bLoc.x);
            const fy = Math.floor(bLoc.y);
            const fz = Math.floor(bLoc.z);
            const dx = targetLoc.x - fx;
            const dz = targetLoc.z - fz;
            let sx = 0, sz = 0;
            if (Math.abs(dx) >= Math.abs(dz)) sx = dx > 0 ? 1 : (dx < 0 ? -1 : 0);
            else sz = dz > 0 ? 1 : (dz < 0 ? -1 : 0);

            if (sx !== 0 || sz !== 0) {
                const bridgePos = { x: fx + sx, y: fy - 1, z: fz + sz };
                const footPos = { x: fx + sx, y: fy, z: fz + sz };
                const headPos = { x: fx + sx, y: fy + 1, z: fz + sz };
                try {
                    // Bersihkan daun/vine di ruang badan target jembatan dulu agar tidak mentok lalu jatuh
                    for (const sp of [footPos, headPos]) {
                        const sb = dim.getBlock(sp);
                        if (sb && !sb.isAir && !this.isPassableBlock(sb)) {
                            const sid = (sb.typeId || "").toLowerCase();
                            if (sid.includes("leaves") || sid.includes("vine") || sid.includes("cocoa")) {
                                dim.setBlockType(sp, "minecraft:air");
                            }
                        }
                    }
                    const fBlk = dim.getBlock(footPos);
                    const hBlk = dim.getBlock(headPos);
                    const spaceFree = (!fBlk || fBlk.isAir || this.isPassableBlock(fBlk)) && (!hBlk || hBlk.isAir || this.isPassableBlock(hBlk));
                    if (spaceFree) {
                        const belowNext = dim.getBlock(bridgePos);
                        if (belowNext && (belowNext.isAir || this.isPassableBlock(belowNext))) {
                            const blockId = this.consumeOneScaffoldBlock();
                            if (blockId) {
                                dim.setBlockType(bridgePos, blockId);
                                const exists = this.pillarBlocks.some((p) => p.x === bridgePos.x && p.y === bridgePos.y && p.z === bridgePos.z);
                                if (!exists) this.pillarBlocks.push({ x: bridgePos.x, y: bridgePos.y, z: bridgePos.z, typeId: blockId });
                                this.bot.stopMoving();
                                this.bot.teleport({ x: bridgePos.x + 0.5, y: bridgePos.y + 1.05, z: bridgePos.z + 0.5 }, { dimension: dim });
                                this.lastActionLabel = "bridge_branch";
                                return true;
                            }
                            // Kehabisan bahan saat mau bridge cabang -> blacklist cabang ini & turun rapi sampai tanah!
                            this.blacklistBlock(targetLoc, 60);
                            this.pillarDescending = true;
                            if (this.cleanupPillar(dim)) return true;
                            return false;
                        } else if (this.isSolidGround(belowNext)) {
                            this.bot.stopMoving();
                            this.bot.teleport({ x: bridgePos.x + 0.5, y: bridgePos.y + 1.05, z: bridgePos.z + 0.5 }, { dimension: dim });
                            this.lastActionLabel = "step_branch";
                            return true;
                        }
                    }
                } catch {}
            }
        }

        // ANTI-JATUH DARI PILLAR: Jika masih berdiri di atas pillar tetapi target kayu berikutnya di bawah / terlalu jauh / pohon lain ->
        // JANGAN jalankan navigateSmart (bikin loncat jatuh)! Turun rapi dengan membersihkan blok dirt pillar satu per satu dulu!
        if (this.pillarBlocks.length > 0) {
            if (this.cleanupPillar(dim)) return true;
        }

        const tKey = this.blockKey(targetLoc);
        let forceNavNow = false;
        if (this.navTargetKey !== tKey) {
            this.navTargetKey = tKey;
            this.navStartTick = Main.currentTick;
            this.navStartPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            forceNavNow = true;
        } else if (Main.currentTick - this.navStartTick > 40) {
            // Jika 2 detik jalan menuju blok ini tapi jarak gerak < 0.6 blok -> gali penghalang di depan (KECUALI dirt permukaan saat mode mining ore!)
            if (this.navStartPos && dist3(bLoc, this.navStartPos) < 0.6) {
                const blockSurfaceDirtChew = !onlyGroundReachable && !!ORE_TARGETS[this.mode]
                    && !this.isUnderStoneLayer(dim, Math.floor(bLoc.x), Math.floor(bLoc.y), Math.floor(bLoc.z))
                    && targetLoc.y < bLoc.y - 1;
                if (!blockSurfaceDirtChew && this.tryBreakBlockingObstacle(dim, blockCenter.x, blockCenter.y, blockCenter.z)) {
                    this.navStartTick = Main.currentTick;
                    this.navStartPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
                    return true;
                }
                const cleared = this.clearBlockingLeaves(dim, blockCenter.x, blockCenter.z);
                if (cleared) {
                    try { this.bot.jump(); } catch {}
                    this.navStartTick = Main.currentTick;
                    this.navStartPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
                    forceNavNow = true;
                } else {
                    this.blacklistBlock(targetLoc, 45);
                    this.navTargetKey = null;
                    return false;
                }
            } else {
                this.navStartTick = Main.currentTick;
                this.navStartPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            }
        }

        this.lastActionLabel = "walk:" + block.typeId.replace("minecraft:", "") + "@" + targetLoc.x + "," + targetLoc.y + "," + targetLoc.z;
        if (forceNavNow || Main.currentTick - this.lastWorkNavTick >= 35) {
            this.lastWorkNavTick = Main.currentTick;
            const stand = this.findStandSpotNear(dim, targetLoc, bLoc.y);
            const okNav = stand
                ? this.navigateSmart(dim, stand.x, stand.z, stand.y, 1.0, false)
                : this.navigateSmart(dim, blockCenter.x, blockCenter.z, bLoc.y, 1.0, false);
            if (!okNav) {
                const blockSurfaceDirtChew = !onlyGroundReachable && !!ORE_TARGETS[this.mode]
                    && !this.isUnderStoneLayer(dim, Math.floor(bLoc.x), Math.floor(bLoc.y), Math.floor(bLoc.z))
                    && targetLoc.y < bLoc.y - 1;
                // Jika terhalang batu/tanah bawah tanah (<= 8 blok), gali penghalangnya; jika masih di tanah permukaan -> biarkan digCleanEntryToStone/tickDeepOreMining turun rapi!
                if (!blockSurfaceDirtChew && horizDist <= 8 && this.tryBreakBlockingObstacle(dim, blockCenter.x, blockCenter.y, blockCenter.z)) {
                    return true;
                }
                this.blacklistBlock(targetLoc, 45);
                this.navTargetKey = null;
                return false;
            }
        }
        return true;
    }
};
