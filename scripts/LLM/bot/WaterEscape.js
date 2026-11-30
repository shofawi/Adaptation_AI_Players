import { SOFT_OBSTACLES, ROCK_OBSTACLES, dist3 } from "LLM/bot/BotConstants";

export const WaterEscape = {
    isWaterBlock(b) {
        if (!b) return false;
        const id = (b.typeId || "").toLowerCase();
        return id === "minecraft:water" || id === "minecraft:flowing_water";
    },

    // Bedakan ARUS AIR (flowing_water / liquid_depth > 0) vs AIR TENANG (source block liquid_depth === 0 untuk nyelam cari ikan!)
    isFlowingWaterBlock(b) {
        if (!b) return false;
        const id = (b.typeId || "").toLowerCase();
        if (id === "minecraft:flowing_water") return true;
        if (id === "minecraft:water") {
            try {
                const depth = b.permutation?.getState("liquid_depth");
                if (typeof depth === "number" && depth > 0) return true;
            } catch {}
        }
        return false;
    },

    pushSwim(vx, vy, vz) {
        try {
            this.bot.applyKnockback({ x: vx, z: vz }, vy);
        } catch (err) {
            if (!this.warnedSwimPush) {
                this.warnedSwimPush = true;
                console.warn("[RealBotManager] pushSwim warn:", err?.message || err);
            }
        }
    },

    // Deteksi kolom ARUS AIR TERJUN yang mengarah ke ATAS (HANYA air mengalir/arus, BUKAN laut/danau tenang!)
    findUpwardWaterColumn(dim, fx, fy, fz, radius = 2, requireFlowing = true) {
        let best = null;
        let bestScore = Infinity;
        for (let r = 0; r <= radius; r++) {
            for (let dx = -r; dx <= r; dx++) {
                for (let dz = -r; dz <= r; dz++) {
                    if (r > 0 && Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                    const wx = fx + dx;
                    const wz = fz + dz;
                    try {
                        const b0 = dim.getBlock({ x: wx, y: fy, z: wz });
                        const b1 = dim.getBlock({ x: wx, y: fy + 1, z: wz });
                        const b2 = dim.getBlock({ x: wx, y: fy + 2, z: wz });
                        if (!(this.isWaterBlock(b0) || this.isWaterBlock(b1))) continue;
                        if (!this.isWaterBlock(b1) || !this.isWaterBlock(b2)) continue;
                        let hasFlow = this.isFlowingWaterBlock(b0) || this.isFlowingWaterBlock(b1) || this.isFlowingWaterBlock(b2);
                        let topY = fy + 2;
                        for (let y = fy + 3; y <= fy + 24; y++) {
                            const by = dim.getBlock({ x: wx, y, z: wz });
                            if (this.isWaterBlock(by)) {
                                if (this.isFlowingWaterBlock(by)) hasFlow = true;
                                topY = y;
                            } else break;
                        }
                        if (requireFlowing && !hasFlow) continue;
                        const horiz = Math.hypot(dx, dz);
                        const height = topY - fy;
                        const score = horiz * 3 - height * 0.5;
                        if (score < bestScore) {
                            bestScore = score;
                            best = { x: wx + 0.5, z: wz + 0.5, topY, height };
                        }
                    } catch {}
                }
            }
            if (best && r <= 2) break;
        }
        return best;
    },

    // Baca level kedalaman air (0 = source/tenang, 1..7 = mengalir mendatar, 8..15 = jatuh vertikal, -1 = bukan air)
    getWaterDepth(b) {
        if (!b || !this.isWaterBlock(b)) return -1;
        try {
            const d = b.permutation?.getState("liquid_depth");
            if (typeof d === "number") return d;
        } catch {}
        return (b.typeId || "").toLowerCase() === "minecraft:flowing_water" ? 4 : 0;
    },

    // Hitung vektor arah arus air mengalir berdasarkan gradien liquid_depth (dari depth kecil -> depth besar)
    getWaterFlowVector(dim, fx, fy, fz) {
        let vx = 0;
        let vz = 0;
        try {
            const curRaw = this.getWaterDepth(dim.getBlock({ x: fx, y: fy, z: fz }));
            const curH = curRaw < 0 ? 4 : (curRaw >= 8 ? 0 : curRaw);
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            for (const [dx, dz] of dirs) {
                const nb = dim.getBlock({ x: fx + dx, y: fy, z: fz + dz });
                if (this.isWaterBlock(nb)) {
                    const ndRaw = this.getWaterDepth(nb);
                    const ndH = ndRaw >= 8 ? 0 : ndRaw;
                    const diff = ndH - curH;
                    if (diff !== 0) {
                        vx += dx * diff;
                        vz += dz * diff;
                    }
                } else if (nb && nb.isAir) {
                    const below = dim.getBlock({ x: fx + dx, y: fy - 1, z: fz + dz });
                    if (below && (below.isAir || this.isWaterBlock(below))) {
                        vx += dx * 2;
                        vz += dz * 2;
                    }
                }
            }
        } catch {}
        const len = Math.hypot(vx, vz);
        if (len > 0.05) return { x: vx / len, z: vz / len, strength: len };
        return { x: 0, z: 0, strength: 0 };
    },

    // SUMBAT SUMBER AIR GUA / AIR TERJUN (Plug the Source): tutup mata air gua kecil dengan 1 blok, BUKAN sungai/danau/genangan permukaan!
    tryPlugCaveWaterSource(dim, bLoc) {
        if (this.noBreakMode || this.isPosProtected(bLoc, dim?.id)) return false;
        if (Main.currentTick - this.lastWaterPlugTick < 40) return false;
        if (Main.currentTick < (this.waterPlugCooldownUntilTick || 0)) return false;
        if (!this.hasScaffoldBlock()) return false;
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);

        // Cek apakah ini sungai/danau/laut terbuka (banyak source block liquid_depth === 0 di sekitar) -> JANGAN disumbat!
        let openSources = 0;
        try {
            for (let dx = -3; dx <= 3; dx++) {
                for (let dz = -3; dz <= 3; dz++) {
                    const b0 = dim.getBlock({ x: fx + dx, y: fy, z: fz + dz });
                    const b1 = dim.getBlock({ x: fx + dx, y: fy - 1, z: fz + dz });
                    if (this.getWaterDepth(b0) === 0 || this.getWaterDepth(b1) === 0) {
                        openSources++;
                        if (openSources >= 6) return false;
                    }
                }
            }
        } catch {
            return false;
        }

        // Cari titik mata air gua terisolasi (liquid_depth === 0, BUKAN permukaan sungai/kolam berlangit terbuka!) dalam jangkauan 5 blok!
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
        let bestSrc = null;
        let bestDist = Infinity;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        try {
            for (let dy = 0; dy <= 4; dy++) {
                for (let dx = -4; dx <= 4; dx++) {
                    for (let dz = -4; dz <= 4; dz++) {
                        const sx = fx + dx;
                        const sy = fy + dy;
                        const sz = fz + dz;
                        const pos = { x: sx, y: sy, z: sz };
                        if (this.isPosProtected(pos, dim?.id)) continue;
                        const b = dim.getBlock(pos);
                        if (this.getWaterDepth(b) !== 0) continue;

                        const center = { x: sx + 0.5, y: sy + 0.5, z: sz + 0.5 };
                        const dEye = dist3(eyeLoc, center);
                        if (dEye > 5.0) continue;
                        // Jangan taruh tepat di posisi badan/kepala Ahmad sendiri!
                        if (Math.hypot(center.x - bLoc.x, center.z - bLoc.z) < 0.85 && Math.abs(center.y - (bLoc.y + 0.8)) < 1.1) continue;
                        // ANTI-TAMBAL SUNGAI/KOLAM PERMUKAAN: jika sumber air di atas berlangit terbuka (genangan/sungai/danau permukaan), JANGAN disumbat! Berenang keluar saja!
                        if (this.hasOpenSkyAbove(dim, sx, sy, sz, 24)) continue;

                        // Cek luas badan air di ketinggian sy sendiri (radius 2): kalau >= 4 source block di sy -> itu kolam/aquifer luas, BUKAN mata air tunggal!
                        let pondSourcesAtSy = 0;
                        for (let px = -2; px <= 2 && pondSourcesAtSy < 4; px++) {
                            for (let pz = -2; pz <= 2 && pondSourcesAtSy < 4; pz++) {
                                if (this.getWaterDepth(dim.getBlock({ x: sx + px, y: sy, z: sz + pz })) === 0) {
                                    pondSourcesAtSy++;
                                }
                            }
                        }
                        if (pondSourcesAtSy >= 4) continue;

                        let srcNeighbors = 0;
                        let feedsFlow = false;
                        for (const [nx, nz] of dirs) {
                            const nb = dim.getBlock({ x: sx + nx, y: sy, z: sz + nz });
                            const nd = this.getWaterDepth(nb);
                            if (nd === 0) srcNeighbors++;
                            else if (nd > 0) feedsFlow = true;
                        }
                        const below = dim.getBlock({ x: sx, y: sy - 1, z: sz });
                        if (below && (below.isAir || this.isFlowingWaterBlock(below))) feedsFlow = true;

                        if (srcNeighbors <= 1 && feedsFlow && dEye < bestDist) {
                            bestDist = dEye;
                            bestSrc = pos;
                        }
                    }
                }
            }
        } catch {}

        if (!bestSrc) return false;
        const blockId = this.consumeOneScaffoldBlock();
        if (!blockId) return false;

        try {
            this.lastWaterPlugTick = Main.currentTick;
            this.waterPlugRecentCount = (Main.currentTick - (this.waterPlugWindowTick || 0) < 300)
                ? ((this.waterPlugRecentCount || 0) + 1) : 1;
            this.waterPlugWindowTick = Main.currentTick;
            if (this.waterPlugRecentCount >= 2) {
                // Maksimal 2x sumbat dalam 15 detik: jika air masih mengalir, berhenti menambal & langsung berenang/gali keluar!
                this.waterPlugCooldownUntilTick = Main.currentTick + 300;
            }
            this.bot.lookAtBlock(bestSrc);
            dim.setBlockType(bestSrc, blockId);
            try { dim.playSound("dig.stone", { x: bestSrc.x + 0.5, y: bestSrc.y + 0.5, z: bestSrc.z + 0.5 }); } catch {}
            this.waterEscapeTarget = null;
            this.climbingWaterfallTarget = null;
            this.lastActionLabel = "plug_water_source";
            return true;
        } catch {
            return false;
        }
    },

    // GALI CERUK KERING 1x2 DI DINDING SAMPING (Carve a Foothold) saat terjebak arus mepet tebing gua!
    tryCarveWaterFoothold(dim, bLoc, flowVec) {
        if (this.noBreakMode || this.isPosProtected(bLoc, dim?.id)) return false;
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);

        // Jika sedang menggali blok ceruk sebelumnya & bloknya masih ada -> lanjutkan sampai pecah (dengan timeout anti-macet bawah air!)
        if (this.footholdBreakLoc) {
            try {
                const cur = dim.getBlock(this.footholdBreakLoc);
                const center = { x: this.footholdBreakLoc.x + 0.5, y: this.footholdBreakLoc.y + 0.5, z: this.footholdBreakLoc.z + 0.5 };
                const elapsed = Main.currentTick - (this.footholdBreakStartTick || 0);
                if (cur && !cur.isAir && !this.isPassableBlock(cur) && !this.isWaterBlock(cur) && dist3(bLoc, center) <= 4.6) {
                    const id = (cur.typeId || "").toLowerCase();
                    const canDigNow = !this.isPosProtected(this.footholdBreakLoc, dim?.id) && !this.hasAdjacentLava(dim, this.footholdBreakLoc)
                        && (SOFT_OBSTACLES.has(id) || id.includes("leaves") || ((ROCK_OBSTACLES.has(id) || id.includes("stone") || id.includes("deepslate")) && this.getPickaxeTier() >= 1));
                    if (canDigNow && elapsed >= 35) {
                        // Di bawah air breakBlock sering terputus karena bobbing/makan -> selesaikan bersih setelah ~1.75 detik menggali aktif!
                        dim.setBlockType(this.footholdBreakLoc, "minecraft:air");
                        try { dim.playSound("dig.stone", center); } catch {}
                        this.footholdBreakLoc = null;
                    } else if (elapsed > 70 || !canDigNow) {
                        try { this.bot.stopBreakingBlock(); } catch {}
                        this.blacklistBlock(this.footholdBreakLoc, 25);
                        this.footholdBreakLoc = null;
                    } else {
                        this.lastActionLabel = "carve_foothold";
                        this.selectToolForBlock(cur.typeId);
                        this.bot.lookAtBlock(this.footholdBreakLoc);
                        if (elapsed === 10 || elapsed === 20) {
                            try { this.bot.breakBlock(this.footholdBreakLoc); } catch {}
                        }
                        return true;
                    }
                } else {
                    this.footholdBreakLoc = null;
                }
            } catch {
                this.footholdBreakLoc = null;
            }
        }

        // Urutkan 4 arah dinding: prioritaskan menyamping 90° terhadap arus (bukan lawan hulu!)
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        if (flowVec && flowVec.strength > 0.05) {
            dirs.sort((a, b) => {
                const dotA = a[0] * flowVec.x + a[1] * flowVec.z;
                const dotB = b[0] * flowVec.x + b[1] * flowVec.z;
                const penA = Math.abs(dotA) + (dotA < -0.3 ? 1.5 : 0);
                const penB = Math.abs(dotB) + (dotB < -0.3 ? 1.5 : 0);
                return penA - penB;
            });
        }

        const isUnsafeLiquid = (b) => {
            if (!b) return false;
            const id = (b.typeId || "").toLowerCase();
            return id.includes("lava") || this.isWaterBlock(b);
        };

        for (const [dx, dz] of dirs) {
            try {
                const px = fx + dx;
                const pz = fz + dz;

                // Cek keamanan balik dinding & langit-langit DULU sebelum menaruh/memecah blok apa pun (ANTI SPAM BLOK!)
                const backFeet = dim.getBlock({ x: px + dx, y: fy, z: pz + dz });
                const backHead = dim.getBlock({ x: px + dx, y: fy + 1, z: pz + dz });
                const ceilBlk = dim.getBlock({ x: px, y: fy + 2, z: pz });
                if (isUnsafeLiquid(backFeet) || isUnsafeLiquid(backHead) || (ceilBlk && (ceilBlk.typeId || "").toLowerCase().includes("lava"))) continue;

                const bFloor = dim.getBlock({ x: px, y: fy - 1, z: pz });
                const floorSolid = this.isSolidGround(bFloor);
                if (!floorSolid && !this.hasScaffoldBlock(false)) continue;

                const bFeet = dim.getBlock({ x: px, y: fy, z: pz });
                const bHead = dim.getBlock({ x: px, y: fy + 1, z: pz });
                const feetClear = !bFeet || bFeet.isAir || this.isPassableBlock(bFeet);
                const headClear = !bHead || bHead.isAir || this.isPassableBlock(bHead);

                if (feetClear && headClear) {
                    // Baru taruh 1 blok pijakan lantai TEPAT saat ceruk sudah terbuka & siap dipijak!
                    if (!floorSolid) {
                        const sc = this.consumeOneScaffoldBlock(false);
                        if (!sc) continue;
                        dim.setBlockType({ x: px, y: fy - 1, z: pz }, sc);
                    }
                    this.bot.stopMoving();
                    try { this.bot.stopSwimming(); } catch {}
                    this.bot.teleport({ x: px + 0.5, y: fy + 0.05, z: pz + 0.5 }, { dimension: dim });
                    this.waterEscapeTarget = null;
                    this.lastActionLabel = "enter_dry_foothold";
                    return true;
                }

                const targetPos = !headClear ? { x: px, y: fy + 1, z: pz } : { x: px, y: fy, z: pz };
                const targetBlk = !headClear ? bHead : bFeet;
                if (!targetBlk) continue;
                const id = (targetBlk.typeId || "").toLowerCase();
                const canDig = SOFT_OBSTACLES.has(id) || id.includes("leaves")
                    || ((ROCK_OBSTACLES.has(id) || id.includes("stone") || id.includes("deepslate")) && this.getPickaxeTier() >= 1);
                if (!canDig) continue;

                this.selectToolForBlock(targetBlk.typeId);
                this.bot.lookAtBlock(targetPos);
                this.bot.breakBlock(targetPos);
                this.footholdBreakLoc = targetPos;
                this.footholdBreakStartTick = Main.currentTick;
                this.waterEscapeTarget = { x: px + 0.5, y: fy, z: pz + 0.5 };
                this.lastActionLabel = "carve_foothold";
                return true;
            } catch {}
        }
        return false;
    },

    // KELUAR GUA BAWAH AIR / AQUIFER (atas batu, bawah full air): berenang ke atap batu -> gali kantong udara kering 2 blok ke atas -> naik & sumbat air di bawah kaki!
    tryEscapeAquiferCeiling(dim, bLoc) {
        if (this.noBreakMode || this.isPosProtected(bLoc, dim?.id)) return false;
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);

        // Jika belum punya pickaxe tapi bawa kayu -> craft Wooden Pickaxe darurat dulu agar bisa bobol atap batu!
        if (this.getPickaxeTier() < 1 && this.ensurePlanks(5) && this.ensureSticks(2)) {
            if (this.consumeItems((id) => id.endsWith("_planks"), 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:wooden_pickaxe", 1);
            }
        }

        // 1. Cek ke atas (dy = 2..16): cari ruang udara 2-blok penuh (bisa berdiri kering!) ATAU atap batu padat (termasuk celah udara sempit 1 blok di bawah atap batu!)
        let roofY = null;
        let air2Y = null;
        const isAirLike = (b) => !b || b.isAir || this.isPassableBlock(b);
        try {
            for (let dy = 2; dy <= 16; dy++) {
                const y = fy + dy;
                const b = dim.getBlock({ x: fx, y, z: fz });
                if (isAirLike(b)) {
                    const bAbove = dim.getBlock({ x: fx, y: y + 1, z: fz });
                    if (isAirLike(bAbove)) {
                        air2Y = y;
                        break;
                    }
                    // Celah udara cuma 1 blok lalu langsung atap batu di y+1 -> catat roofY = y+1 agar atapnya DIBOBOL, jangan berenang mentok selamanya!
                    if (bAbove && !this.isWaterBlock(bAbove)) {
                        roofY = y + 1;
                        break;
                    }
                    continue;
                }
                if (!this.isWaterBlock(b)) {
                    roofY = y;
                    break;
                }
            }
        } catch {}

        // 1a. Jika ruang udara 2-blok sudah tepat di atas permukaan air (air2Y <= fy+2):
        // JANGAN SPAM BLOK DI TENGAH AIR! Cukup muncul ke permukaan air untuk bernapas, lalu berenang ke tepi dinding/dryland!
        if (air2Y !== null && air2Y <= fy + 2) {
            try {
                try { this.bot.stopSwimming(); } catch {}
                this.bot.jump();
                this.pushSwim(0, 0.36, 0);
                this.submergedTicks = 0;
                this.lastActionLabel = "aquifer_surface_breath(Y:" + air2Y + ")";
                return true;
            } catch {}
        }

        // 1b. Jika ada ruang udara 2-blok lebih tinggi (> fy+2) dan belum macet -> berenang lurus ke atas menuju permukaan air!
        if (air2Y !== null && roofY === null && this.waterStuckTicks < 35) {
            this.lastActionLabel = "aquifer_swim_air(Y:" + fy + "->" + air2Y + ")";
            try {
                this.bot.swim();
                this.bot.jump();
                this.pushSwim(0, 0.44, 0);
            } catch {}
            return true;
        }

        // Jika atap batu masih jauh (> 4 blok di atas kaki) -> berenang naik mendekati atap batu dulu!
        if (roofY === null || roofY > fy + 4) {
            this.lastActionLabel = "aquifer_swim_up(Y:" + fy + ")";
            try {
                this.bot.swim();
                this.bot.jump();
                this.pushSwim(0, 0.44, 0);
            } catch {}
            return true;
        }

        // Atap batu sudah dekat (fy+2 .. fy+4)!
        // Pastikan di atas atap tidak ada lava atau bedrock
        const isLava = (b) => b && (b.typeId || "").toLowerCase().includes("lava");
        const isUnbreak = (b) => {
            if (!b) return false;
            const id = (b.typeId || "").toLowerCase();
            return id === "minecraft:bedrock" || id === "minecraft:barrier" || id === "minecraft:obsidian" || id === "minecraft:reinforced_deepslate";
        };
        try {
            const b1 = dim.getBlock({ x: fx, y: fy + 2, z: fz });
            const b2 = dim.getBlock({ x: fx, y: fy + 3, z: fz });
            const bTop = dim.getBlock({ x: fx, y: fy + 4, z: fz });
            if (isLava(b1) || isLava(b2) || isLava(bTop) || isUnbreak(b1) || isUnbreak(b2)) {
                return false;
            }

            // Gali ruang kering 2 blok (fy+2 dan fy+3) ke dalam atap batu! (Darurat tenggelam: boleh bobol batu bahkan tanpa pickaxe agar tidak mati terjebak!)
            const canBreakRoof = (blk) => {
                if (!blk || blk.isAir || this.isPassableBlock(blk) || this.isWaterBlock(blk)) return false;
                const id = (blk.typeId || "").toLowerCase();
                if (isLava(blk) || isUnbreak(blk)) return false;
                return SOFT_OBSTACLES.has(id) || id.includes("leaves") || this.getPickaxeTier() >= 1 || this.submergedTicks >= 40 || this.waterStuckTicks >= 30;
            };

            if (canBreakRoof(b1)) {
                this.selectToolForBlock(b1.typeId);
                this.bot.lookAtBlock({ x: fx, y: fy + 2, z: fz });
                // Di bawah air, hancurkan cepat kantong atap agar Ahmad tidak tenggelam (menggunakan durasi pecah alami jika masih ada napas, atau bantu bobol saat oksigen kritis)
                if (this.submergedTicks >= 100 || (this.footholdBreakLoc && this.footholdBreakLoc.x === fx && this.footholdBreakLoc.y === fy + 2 && this.footholdBreakLoc.z === fz && Main.currentTick - this.breakingStartTick >= 35)) {
                    dim.setBlockType({ x: fx, y: fy + 2, z: fz }, "minecraft:air");
                    try { dim.playSound("dig.stone", { x: fx + 0.5, y: fy + 2.5, z: fz + 0.5 }); } catch {}
                    this.footholdBreakLoc = null;
                } else {
                    if (!this.footholdBreakLoc || this.footholdBreakLoc.y !== fy + 2) {
                        this.bot.breakBlock({ x: fx, y: fy + 2, z: fz });
                        this.footholdBreakLoc = { x: fx, y: fy + 2, z: fz };
                        this.breakingStartTick = Main.currentTick;
                    }
                    this.bot.jump();
                    this.pushSwim(0, 0.25, 0);
                }
                this.lastActionLabel = "aquifer_dig_roof(Y:" + (fy + 2) + ")";
                return true;
            }

            if (canBreakRoof(b2)) {
                this.selectToolForBlock(b2.typeId);
                this.bot.lookAtBlock({ x: fx, y: fy + 3, z: fz });
                if (this.submergedTicks >= 100 || (this.footholdBreakLoc && this.footholdBreakLoc.x === fx && this.footholdBreakLoc.y === fy + 3 && this.footholdBreakLoc.z === fz && Main.currentTick - this.breakingStartTick >= 35)) {
                    dim.setBlockType({ x: fx, y: fy + 3, z: fz }, "minecraft:air");
                    try { dim.playSound("dig.stone", { x: fx + 0.5, y: fy + 3.5, z: fz + 0.5 }); } catch {}
                    this.footholdBreakLoc = null;
                } else {
                    if (!this.footholdBreakLoc || this.footholdBreakLoc.y !== fy + 3) {
                        this.bot.breakBlock({ x: fx, y: fy + 3, z: fz });
                        this.footholdBreakLoc = { x: fx, y: fy + 3, z: fz };
                        this.breakingStartTick = Main.currentTick;
                    }
                    this.bot.jump();
                    this.pushSwim(0, 0.25, 0);
                }
                this.lastActionLabel = "aquifer_dig_roof(Y:" + (fy + 3) + ")";
                return true;
            }

            // Kedua blok kantong udara (fy+2 & fy+3) sudah terbuka!
            // HANYA taruh blok pijakan dari tas ASLI (JANGAN spawn cobblestone gaib!) dan ada cooldown 3 detik agar tidak pernah spam blok!
            const b1Now = dim.getBlock({ x: fx, y: fy + 2, z: fz });
            const b2Now = dim.getBlock({ x: fx, y: fy + 3, z: fz });
            if ((!b1Now || b1Now.isAir || this.isPassableBlock(b1Now)) && (!b2Now || b2Now.isAir || this.isPassableBlock(b2Now))) {
                const canPlug = Main.currentTick - this.lastWaterPlugTick >= 60 && this.hasScaffoldBlock(false);
                if (canPlug) {
                    const plugId = this.consumeOneScaffoldBlock(false);
                    if (plugId) {
                        this.lastWaterPlugTick = Main.currentTick;
                        dim.setBlockType({ x: fx, y: fy + 1, z: fz }, plugId);
                        this.bot.stopMoving();
                        try { this.bot.stopSwimming(); } catch {}
                        this.bot.teleport({ x: fx + 0.5, y: fy + 2.05, z: fz + 0.5 }, { dimension: dim });
                        try { dim.playSound("dig.stone", { x: fx + 0.5, y: fy + 1.5, z: fz + 0.5 }); } catch {}
                        this.waterEscapeTarget = null;
                        this.footholdBreakLoc = null;
                        this.submergedTicks = 0;
                        this.waterStuckTicks = 0;
                        this.lastActionLabel = "aquifer_dry_pocket(Y:" + (fy + 2) + ")";
                        return true;
                    }
                }
                // Tidak punya blok pijakan di tas -> cukup berenang naik masuk ke kantong udara untuk bernapas tanpa spam blok!
                try { this.bot.stopSwimming(); } catch {}
                this.bot.jump();
                this.pushSwim(0, 0.38, 0);
                this.submergedTicks = 0;
                this.lastActionLabel = "aquifer_breath_pocket(Y:" + (fy + 2) + ")";
                return true;
            }
        } catch {}
        return false;
    },

    // HANCURKAN BLOK BATU/TANAH PENGHALANG SAAT BERENANG MENUJU DRYLAND (tanpa diblokir hasAdjacentHazard air, tetap hindari lava & Zona Aman!)
    tryBreakWaterPathObstacle(dim, bLoc, targetPos) {
        if (!targetPos || this.noBreakMode || this.isPosProtected(bLoc, dim?.id)) return false;
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.55, z: bLoc.z };

        // Jika belum punya pickaxe tapi bawa kayu -> craft Wooden Pickaxe darurat dulu agar bisa bobol batu!
        if (this.getPickaxeTier() < 1 && this.ensurePlanks(5) && this.ensureSticks(2)) {
            if (this.consumeItems((id) => id.endsWith("_planks"), 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:wooden_pickaxe", 1);
            }
        }

        const dx = targetPos.x - bLoc.x;
        const dz = targetPos.z - bLoc.z;
        const horiz = Math.hypot(dx, dz) || 1;
        const sx = Math.abs(dx) >= 0.35 ? (dx > 0 ? 1 : -1) : 0;
        const sz = Math.abs(dz) >= 0.35 ? (dz > 0 ? 1 : -1) : 0;
        const dyTarget = targetPos.y - bLoc.y;

        const candidates = [];
        // 1. Jika tujuan lebih tinggi -> bersihkan atap batu di atas kepala & overhang di tepi depan!
        if (dyTarget >= 0.3) {
            candidates.push({ x: fx, y: fy + 2, z: fz });
            if (sx !== 0 || sz !== 0) candidates.push({ x: fx + sx, y: fy + 2, z: fz + sz });
        }
        // 2. Blok batu/tanah tepat di depan wajah & kaki menuju dryland (termasuk komponen kardinal kalau diagonal!)
        if (sx !== 0 || sz !== 0) {
            candidates.push({ x: fx + sx, y: fy + 1, z: fz + sz });
            candidates.push({ x: fx + sx, y: fy, z: fz + sz });
            if (sx !== 0 && sz !== 0) {
                candidates.push({ x: fx + sx, y: fy + 1, z: fz });
                candidates.push({ x: fx, y: fy + 1, z: fz + sz });
                candidates.push({ x: fx + sx, y: fy, z: fz });
                candidates.push({ x: fx, y: fy, z: fz + sz });
            }
            if (horiz <= 4.5 && dyTarget >= 0.3) {
                candidates.push({ x: fx + sx, y: fy + 3, z: fz + sz });
            }
        }

        const forbidden = [
            "bedrock", "barrier", "obsidian", "reinforced_deepslate", "spawner",
            "chest", "barrel", "furnace", "bed", "crafting_table", "enchanting", "anvil"
        ];
        const canBreakUnderwater = (pos, blk) => {
            if (!blk || blk.isAir || this.isPassableBlock(blk) || this.isWaterBlock(blk)) return false;
            if (this.isPosProtected(pos, dim?.id) || this.isPlayerBuiltBlock(blk.typeId)) return false;
            if (this.hasAdjacentLava(dim, pos)) return false;
            const id = (blk.typeId || "").toLowerCase();
            if (id.includes("lava") || forbidden.some((kw) => id.includes(kw))) return false;
            if (SOFT_OBSTACLES.has(id) || id.includes("leaves") || id.includes("vine")) return true;
            return this.getPickaxeTier() >= 1 || this.waterStuckTicks >= 30 || this.submergedTicks >= 40;
        };

        for (const p of candidates) {
            try {
                const center = { x: p.x + 0.5, y: p.y + 0.5, z: p.z + 0.5 };
                if (dist3(eyeLoc, center) > 4.6) continue;
                const blk = dim.getBlock(p);
                if (!canBreakUnderwater(p, blk)) continue;

                this.selectToolForBlock(blk.typeId);
                this.bot.lookAtBlock(p);
                const sameLoc = this.footholdBreakLoc && this.footholdBreakLoc.x === p.x && this.footholdBreakLoc.y === p.y && this.footholdBreakLoc.z === p.z;
                if (sameLoc && Main.currentTick - this.breakingStartTick >= 35) {
                    // Di bawah air kecepatan gali Bedrock sangat lambat (5x lebih lama) -> selesaikan bersih setelah ~1.75 detik menggali aktif!
                    dim.setBlockType(p, "minecraft:air");
                    try { dim.playSound("dig.stone", center); } catch {}
                    this.footholdBreakLoc = null;
                } else {
                    if (!sameLoc) {
                        this.bot.breakBlock(p);
                        this.footholdBreakLoc = { x: p.x, y: p.y, z: p.z };
                        this.breakingStartTick = Main.currentTick;
                    }
                    this.bot.jump();
                    this.pushSwim((dx / horiz) * 0.16, 0.22, (dz / horiz) * 0.16);
                }
                this.lastActionLabel = "water_break:" + blk.typeId.replace("minecraft:", "");
                return true;
            } catch {}
        }
        return false;
    },

    // Saat berenang di bawah lantai rumah panggung / dermaga / jembatan -> cari pintu keluar horizontal ke air/pantai berlangit terbuka!
    findOpenSkyWaterExit(dim, center, maxRadius = 18) {
        const cx = Math.floor(center.x);
        const cy = Math.floor(center.y);
        const cz = Math.floor(center.z);
        let best = null;
        let bestScore = Infinity;

        for (let r = 2; r <= maxRadius; r++) {
            for (let dx = -r; dx <= r; dx++) {
                for (let dz = -r; dz <= r; dz++) {
                    if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                    const gx = cx + dx;
                    const gz = cz + dz;
                    if (!this.hasOpenSkyAbove(dim, gx, cy, gz, 40)) continue;
                    try {
                        const bAt = dim.getBlock({ x: gx, y: cy, z: gz });
                        const bUp = dim.getBlock({ x: gx, y: cy + 1, z: gz });
                        const canSwimOrStand = (bAt && (this.isWaterBlock(bAt) || this.isPassableBlock(bAt)))
                            && (!bUp || this.isWaterBlock(bUp) || this.isPassableBlock(bUp));
                        if (!canSwimOrStand) continue;
                        // Pastikan tidak menabrak tembok penuh tepat di langkah pertama arah keluar ini
                        const stepX = cx + Math.sign(dx);
                        const stepZ = cz + Math.sign(dz);
                        const sBlk = dim.getBlock({ x: stepX, y: cy, z: stepZ });
                        const sDown = dim.getBlock({ x: stepX, y: cy - 1, z: stepZ });
                        const firstClear = (sBlk && (this.isWaterBlock(sBlk) || this.isPassableBlock(sBlk)))
                            || (sDown && (this.isWaterBlock(sDown) || this.isPassableBlock(sDown)));
                        if (!firstClear) continue;
                        if (this.isBlockedByWallToPos(dim, { x: center.x, y: cy - 0.5, z: center.z }, { x: gx, y: cy, z: gz })) continue;
                        const horiz = Math.hypot(dx, dz);
                        const isDry = this.findGroundY(dim, gx, gz, cy + 1, false) !== null;
                        const score = horiz - (isDry ? 2.5 : 0);
                        if (score < bestScore) {
                            bestScore = score;
                            best = { x: gx + 0.5, y: cy, z: gz + 0.5 };
                        }
                    } catch {}
                }
            }
            if (best && r >= 5) break;
        }
        return best;
    },

    findNearestDryLand(dim, center, maxRadius = 14, preferHigher = true, flowVec = null) {
        const cx = Math.floor(center.x);
        const cy = Math.floor(center.y);
        const cz = Math.floor(center.z);
        const botOpenSky = this.hasOpenSkyAbove(dim, cx, cy, cz, 40);
        let best = null;
        let bestScore = Infinity;

        for (let r = 1; r <= maxRadius; r++) {
            for (let dx = -r; dx <= r; dx++) {
                for (let dz = -r; dz <= r; dz++) {
                    if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                    const gx = cx + dx;
                    const gz = cz + dz;
                    const gy = this.findGroundY(dim, gx, gz, cy + 1, false);
                    if (gy === null) continue;
                    if (this.isBlockBlacklisted({ x: gx, y: gy, z: gz })) continue;
                    const dy = gy - cy;
                    if (dy < -1 || dy > 3) continue;
                    // ANTI-TEROBOS LANTAI/TEMBOK RUMAH: JANGAN pilih daratan kering di balik tembok atau di atas lantai rumah yang terhalang atap!
                    if (this.isBlockedByWallToPos(dim, center, { x: gx, y: gy, z: gz })) continue;
                    if (!botOpenSky && dy >= 1) {
                        try {
                            const headAboveBot = dim.getBlock({ x: cx, y: cy + 1, z: cz });
                            const roofAboveBot = dim.getBlock({ x: cx, y: cy + 2, z: cz });
                            const headSolid = headAboveBot && !headAboveBot.isAir && !this.isPassableBlock(headAboveBot) && !this.isWaterBlock(headAboveBot);
                            const roofSolid = roofAboveBot && !roofAboveBot.isAir && !this.isPassableBlock(roofAboveBot) && !this.isWaterBlock(roofAboveBot);
                            if (headSolid || (dy >= 2 && roofSolid)) continue;
                        } catch {}
                    }

                    let dryNeighbors = 0;
                    const nDirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
                    for (const [nx, nz] of nDirs) {
                        const ngy = this.findGroundY(dim, gx + nx, gz + nz, gy, false);
                        if (ngy !== null && Math.abs(ngy - gy) <= 1) dryNeighbors++;
                    }
                    const horiz = Math.hypot(dx, dz) || 1;
                    const downPenalty = (preferHigher && dy < 0) ? 4 : 0;
                    const openBonus = this.hasOpenSkyAbove(dim, gx, gy, gz, 40) ? -4.0 : 0;

                    // Baca arah arus: HINDARI melawan hulu (-dot), PRIORITASKAN potong menyamping (90°) atau tepi landai hilir!
                    let flowBias = 0;
                    if (flowVec && flowVec.strength > 0.05) {
                        const dot = (dx / horiz) * flowVec.x + (dz / horiz) * flowVec.z;
                        if (dot < -0.35) flowBias = 7.0;          // penalti berat melawan arus lurus
                        else if (Math.abs(dot) <= 0.45) flowBias = -2.5; // bonus potong menyamping 90°!
                        else if (dy <= 1) flowBias = -1.2;         // bonus tipis ikut arus ke tepi landai
                    }

                    const score = horiz + Math.max(0, dy) * 1.5 + downPenalty + flowBias + openBonus - dryNeighbors * 0.9;
                    if (score < bestScore) {
                        bestScore = score;
                        best = { x: gx + 0.5, y: gy, z: gz + 0.5 };
                    }
                }
            }
            if (best && r >= 6) break;
        }
        return best;
    },

    tryEscapeWater(dim, bLoc) {
        if (this.aquaticCombatActive) return false;
        let inWater = false;
        let inCurrent = false;
        let headSubmerged = false;
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);
        try {
            inWater = !!this.bot.isInWater;
            const feetBlk = dim.getBlock({ x: fx, y: fy, z: fz });
            const headBlk = dim.getBlock({ x: fx, y: fy + 1, z: fz });
            if (this.isWaterBlock(feetBlk) || this.isWaterBlock(headBlk)) inWater = true;
            if (this.isFlowingWaterBlock(feetBlk) || this.isFlowingWaterBlock(headBlk)) inCurrent = true;
            if (this.isWaterBlock(headBlk)) headSubmerged = true;
        } catch {}

        if (!inWater) {
            // Selalu matikan pose berenang saat di daratan kering (anti "duyung darat"!)
            try { this.bot.stopSwimming(); } catch {}
            this.inWaterTicks = 0;
            this.submergedTicks = 0;
            this.waterStuckTicks = 0;
            this.divingForPrey = false;
            this.waterCheckPos = null;
            this.waterEscapeTarget = null;
            this.climbingWaterfallTarget = null;
            this.swimCruiseTarget = null;
            this.footholdBreakLoc = null;
            return false;
        }

        this.inWaterTicks += 10;
        this.submergedTicks = headSubmerged ? (this.submergedTicks + 10) : 0;
        if (!this.waterCheckPos || Math.hypot(bLoc.x - this.waterCheckPos.x, bLoc.z - this.waterCheckPos.z) >= 0.7 || Math.abs(bLoc.y - this.waterCheckPos.y) >= 0.7) {
            this.waterCheckPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.waterStuckTicks = 0;
        } else {
            this.waterStuckTicks += 10;
        }

        if (headSubmerged || this.divingForPrey) {
            try { this.bot.swim(); } catch {}
        }

        const hpVal = this.bot.getComponent("minecraft:health")?.currentValue ?? 20;

        // PRIORITAS 0 (ARUS GUA / MATA AIR KECIL): Coba SUMBAT SUMBER AIRNYA dulu dengan 1 blok jika terjangkau!
        if (inCurrent && this.tryPlugCaveWaterSource(dim, bLoc)) {
            return true;
        }

        // PRIORITAS 1: Jika ada ARUS AIR TERJUN (flowing water naik ke atas) -> cek apakah puncaknya buntu atap batu ATAU kepala nyangkut overhang batu!
        const wf = Main.currentTick >= (this.waterfallCooldownUntilTick || 0)
            ? this.findUpwardWaterColumn(dim, fx, fy, fz, 2, true)
            : null;
        if (wf && wf.topY >= fy + 2) {
            let topSealed = false;
            let headOverhang = false;
            try {
                const topBlk = dim.getBlock({ x: Math.floor(wf.x), y: wf.topY + 1, z: Math.floor(wf.z) });
                topSealed = !!(topBlk && !topBlk.isAir && !this.isPassableBlock(topBlk) && !this.isWaterBlock(topBlk));
                const aboveHead = dim.getBlock({ x: fx, y: fy + 2, z: fz });
                headOverhang = !!(aboveHead && !aboveHead.isAir && !this.isPassableBlock(aboveHead) && !this.isWaterBlock(aboveHead));
            } catch {}

            // Jika kepala nyangkut overhang/dinding batu saat mau naik ke permukaan air -> BOBOL blok penghalangnya langsung!
            if (!topSealed && (headOverhang || this.waterStuckTicks >= 20 || this.submergedTicks >= 50)) {
                if (this.tryBreakWaterPathObstacle(dim, bLoc, { x: wf.x, y: wf.topY + 1, z: wf.z })) {
                    this.climbingWaterfallTarget = null;
                    return true;
                }
            }

            // Jika puncak buntu atap batu ATAU sudah macet >= 3 detik / tenggelam >= 4.5 detik tidak naik-naik -> BATALKAN swim_up_waterfall, cari jalan keluar lain!
            if ((topSealed && (wf.topY <= fy + 3 || this.waterStuckTicks >= 30 || this.submergedTicks >= 80))
                || this.waterStuckTicks >= 60 || this.submergedTicks >= 90) {
                this.climbingWaterfallTarget = null;
                this.waterfallCooldownUntilTick = Main.currentTick + 160;
                if (this.tryBreakWaterPathObstacle(dim, bLoc, { x: wf.x, y: wf.topY + 1, z: wf.z })) return true;
                if (this.tryCarveWaterFoothold(dim, bLoc, null)) return true;
                if (this.tryEscapeAquiferCeiling(dim, bLoc)) return true;
            } else {
                this.climbingWaterfallTarget = wf;
                this.divingForPrey = false;
                this.waterEscapeTarget = null;
                this.lastActionLabel = "swim_up_waterfall(Y:" + fy + "->Y:" + wf.topY + ")";
                try {
                    if (this.breakingLoc) {
                        this.bot.stopBreakingBlock();
                        this.breakingLoc = null;
                        this.breakingTypeId = null;
                    }
                    const dx = wf.x - bLoc.x;
                    const dz = wf.z - bLoc.z;
                    const d = Math.hypot(dx, dz) || 1;
                    const pullH = d > 0.25 ? Math.min(0.28, d * 0.35) : 0;
                    this.bot.swim();
                    this.bot.moveToLocation({ x: wf.x, y: Math.min(wf.topY + 1, bLoc.y + 2), z: wf.z }, { speed: 1.0 });
                    this.bot.jump();
                    this.pushSwim((dx / d) * pullH, 0.45, (dz / d) * pullH);
                } catch {}
                return true;
            }
        }
        this.climbingWaterfallTarget = null;

        // Jika sedang mengawal / mengikuti player di dalam air (come / guard me): tetap menyelam bersama player (water_breathing aktif), jangan dipaksa naik permukaan!
        if (this.underwaterEscortActive && (this.mode === "follow" || this.mode === "bodyguard") && hpVal > 8) {
            this.waterEscapeTarget = null;
            return false;
        }

        // JIKA BUKAN ARUS (AIR TENANG):
        // - Jika sedang BERBURU HEWAN AIR (squid/glow_squid/ikan/cod/salmon/drowned) ATAU di luar ruangan (laut/danau):
        //   JANGAN kabur ke dryland! Biarkan Ahmad menyelam berburu bebas, hanya naik ambil napas jika tenggelam >= 8s atau HP <= 12!
        const openSkyHere = this.hasOpenSkyAbove(dim, fx, fy, fz, 24);
        const isAquaticHunt = this.divingForPrey
            || (this.mode === "hunt" && /^(fish|ikan|cod|salmon|squid|cumi|glow_squid|drowned)$/i.test((this.huntFilter || "").trim()));
        if (!inCurrent && (openSkyHere || isAquaticHunt)) {
            this.waterEscapeTarget = null;
            if (headSubmerged && (this.submergedTicks >= 160 || hpVal <= 12)) {
                this.divingForPrey = false;
                if (!openSkyHere && this.tryEscapeAquiferCeiling(dim, bLoc)) return true;
                this.lastActionLabel = "swim_breath";
                try {
                    const ceilPos = { x: fx, y: fy + 2, z: fz };
                    const ceilBlk = dim.getBlock(ceilPos);
                    if (ceilBlk && !ceilBlk.isAir && !this.isWaterBlock(ceilBlk)) {
                        const id = (ceilBlk.typeId || "").toLowerCase();
                        if (SOFT_OBSTACLES.has(id) || id.includes("leaves") || (ROCK_OBSTACLES.has(id) && this.getPickaxeTier() >= 1)) {
                            dim.setBlockType(ceilPos, "minecraft:air");
                        }
                    }
                    this.bot.jump();
                    this.pushSwim(0, 0.38, 0);
                } catch {}
                return true;
            }
            return false;
        }

        // GUA BAWAH AIR (AQUIFER, bukan sedang berburu hewan air):
        // PRIORITAS 1: Cari & berenang ke tepi kering (dryLedge) DULU tanpa membobol atap tengah gua!
        // PRIORITAS 2: Hanya jika tidak ada tepi kering / macet >= 2.5 detik / oksigen kritis (>= 6.5 detik) -> gali ceruk dinding atau kantong napas atap!
        if (!inCurrent && !openSkyHere) {
            this.divingForPrey = false;
            if (this.breakingLoc) {
                try { this.bot.stopBreakingBlock(); } catch {}
                this.breakingLoc = null;
                this.breakingTypeId = null;
            }

            // TERJEBAK DI BAWAH LANTAI RUMAH PANGGUNG / DERMAGA / ZONA AMAN:
            // Berenang HORIZONTAL keluar dulu ke perairan berlangit terbuka (0% bobol lantai rumah, 0% seruduk tembok!)
            const inProtectedWater = this.noBreakMode || this.isPosProtected(bLoc, dim?.id);
            let headHitRoof = false;
            try {
                const hBlk = dim.getBlock({ x: fx, y: fy + 1, z: fz });
                headHitRoof = !!(hBlk && !hBlk.isAir && !this.isPassableBlock(hBlk) && !this.isWaterBlock(hBlk));
            } catch {}
            if (inProtectedWater || headHitRoof || this.waterStuckTicks >= 30) {
                const openExit = this.findOpenSkyWaterExit(dim, bLoc, 18);
                if (openExit) {
                    const dx = openExit.x - bLoc.x;
                    const dz = openExit.z - bLoc.z;
                    const horiz = Math.hypot(dx, dz) || 1;
                    this.lastActionLabel = "swim_out_under_roof(" + Math.round(horiz) + "m)";
                    try {
                        this.bot.lookAtLocation(openExit);
                        if (headHitRoof || headSubmerged) this.bot.swim();
                        this.bot.moveToLocation(openExit, { speed: 1.0 });
                        // Jika kepala terbentur lantai rumah di atas -> tahan sedikit ke bawah (-0.08) agar meluncur mulus keluar dari kolong rumah!
                        this.pushSwim((dx / horiz) * 0.34, headHitRoof ? -0.08 : 0.06, (dz / horiz) * 0.34);
                    } catch {}
                    return true;
                }
            }

            if (!this.waterEscapeTarget || Main.currentTick - this.waterTargetTick >= 35) {
                this.waterEscapeTarget = this.findNearestDryLand(dim, bLoc, 16, true, null);
                this.waterTargetTick = Main.currentTick;
            }
            const dryLedge = this.waterEscapeTarget;

            // Oksigen kritis (>= 6.5 detik kepala tenggelam) -> ambil napas dulu!
            if (headSubmerged && this.submergedTicks >= 130) {
                if (this.tryEscapeAquiferCeiling(dim, bLoc)) return true;
            }

            if (dryLedge) {
                const dx = dryLedge.x - bLoc.x;
                const dz = dryLedge.z - bLoc.z;
                const horiz = Math.hypot(dx, dz) || 1;
                const dy = dryLedge.y - bLoc.y;

                if ((horiz <= 5.5 || this.waterStuckTicks >= 20) && this.tryBreakWaterPathObstacle(dim, bLoc, dryLedge)) {
                    return true;
                }
                if (this.waterStuckTicks >= 60) {
                    this.blacklistBlock(dryLedge, 30);
                    this.waterEscapeTarget = null;
                    this.waterStuckTicks = 0;
                    if (this.tryCarveWaterFoothold(dim, bLoc, null)) return true;
                    if (this.tryEscapeAquiferCeiling(dim, bLoc)) return true;
                } else {
                    this.lastActionLabel = "aquifer_to_ledge(" + Math.round(horiz) + "m)";
                    try {
                        this.bot.lookAtLocation(dryLedge);
                        if (headSubmerged) this.bot.swim();
                        else try { this.bot.stopSwimming(); } catch {}
                        const navRes = this.bot.navigateToLocation(dryLedge, 1.0);
                        if (!navRes?.isFullPath) {
                            this.bot.moveToLocation(dryLedge, { speed: 1.0 });
                        }
                        this.bot.jump();
                        this.pushSwim((dx / horiz) * 0.32, dy > 0.2 ? 0.34 : 0.22, (dz / horiz) * 0.32);
                    } catch {}
                    return true;
                }
            }
            // Tidak ada tepi kering sama sekali -> gali ceruk dinding atau kantong napas atap!
            if (this.tryCarveWaterFoothold(dim, bLoc, null)) return true;
            if (this.tryEscapeAquiferCeiling(dim, bLoc)) return true;
        }

        // PRIORITAS 2: TERKENA ARUS HORIZONTAL (flowing_water / liquid_depth 1..7) -> POTONG MENYAMPING / GALI CERUK / NAIK DARATAN!
        // Kecuali saat sedang perjalanan menyeberangi sungai (find_structure / goto / recover_loot) di permukaan & HP aman -> biarkan walkTowardPoint berenang menyeberang!
        const isCrossingTravel = (this.mode === "find_structure" || this.mode === "goto" || this.mode === "recover_loot")
            && !headSubmerged && hpVal >= 14 && this.waterStuckTicks < 40;
        if (isCrossingTravel) {
            this.waterEscapeTarget = null;
            try { this.bot.jump(); } catch {}
            return false;
        }
        this.divingForPrey = false;
        this.lastActionLabel = headSubmerged ? "swim_out_current(sub)" : "swim_out_current";

        const flowVec = this.getWaterFlowVector(dim, fx, fy, fz);

        // Jika sudah terhambat dinding di dalam arus >= 1 detik (20 tick) -> coba GALI CERUK KERING 1x2 di dinding samping dulu!
        if (this.waterStuckTicks >= 20 && this.tryCarveWaterFoothold(dim, bLoc, flowVec)) {
            return true;
        }

        // Jika tetap macet >= 2.5 detik -> blacklist shore lama & ganti target / serahkan ke tryEscapeTrap
        if (this.waterStuckTicks >= 50) {
            if (this.waterEscapeTarget) {
                this.blacklistBlock(this.waterEscapeTarget, 30);
                this.waterEscapeTarget = null;
            }
            if (this.waterStuckTicks >= 70) {
                this.waterStuckTicks = 0;
                return false;
            }
        }

        try {
            if (this.breakingLoc) {
                this.bot.stopBreakingBlock();
                this.breakingLoc = null;
                this.breakingTypeId = null;
            }
            this.bot.jump();
        } catch {}

        if (headSubmerged && this.inWaterTicks >= 30) {
            try {
                const ceilPos = { x: fx, y: fy + 2, z: fz };
                const ceilBlk = dim.getBlock(ceilPos);
                if (ceilBlk && !ceilBlk.isAir && !this.isWaterBlock(ceilBlk)) {
                    const id = (ceilBlk.typeId || "").toLowerCase();
                    if (SOFT_OBSTACLES.has(id) || id.includes("leaves") || (ROCK_OBSTACLES.has(id) && this.getPickaxeTier() >= 1)) {
                        dim.setBlockType(ceilPos, "minecraft:air");
                    }
                }
            } catch {}
        }

        if (!this.waterEscapeTarget || Main.currentTick - this.waterTargetTick >= 40) {
            this.waterEscapeTarget = this.findNearestDryLand(dim, bLoc, 14, true, flowVec);
            this.waterTargetTick = Main.currentTick;
        }
        const shore = this.waterEscapeTarget;

        // Jika tidak ada tepi kering landai sama sekali -> gali ceruk kering di dinding samping, atau jika gua penuh air tanpa udara -> bobol kantong udara atap batu!
        if (!shore) {
            if (this.tryCarveWaterFoothold(dim, bLoc, flowVec)) return true;
            if (!openSkyHere && this.tryEscapeAquiferCeiling(dim, bLoc)) return true;
        }
        if (!openSkyHere && headSubmerged && this.submergedTicks >= 90) {
            if (this.tryEscapeAquiferCeiling(dim, bLoc)) return true;
        }

        if (shore) {
            const dx = shore.x - bLoc.x;
            const dz = shore.z - bLoc.z;
            const horiz = Math.hypot(dx, dz) || 1;
            const dy = shore.y - bLoc.y;

            if (Main.currentTick - this.lastWaterEscapeNavTick >= 10) {
                this.lastWaterEscapeNavTick = Main.currentTick;
                try {
                    this.bot.lookAtLocation(shore);
                    const navRes = this.bot.navigateToLocation(shore, 1.0);
                    if (!navRes?.isFullPath) {
                        this.bot.moveToLocation(shore, { speed: 1.0 });
                    }
                    this.bot.jump();
                    const ux = dx / horiz;
                    const uz = dz / horiz;
                    const pushH = horiz <= 2.2 ? 0.35 : 0.28;
                    const pushY = headSubmerged ? 0.38 : (dy > 0.2 ? 0.32 : 0.20);
                    this.pushSwim(ux * pushH, pushY, uz * pushH);
                } catch {}
            }

            if ((horiz <= 4.5 && (dy > 0.4 || this.waterStuckTicks >= 20)) && this.tryBreakWaterPathObstacle(dim, bLoc, shore)) {
                return true;
            }
            return true;
        }

        // Fallback: potong menyamping 90° dari arah arus (BUKAN lawan hulu!)
        if (Main.currentTick - this.lastWaterEscapeNavTick >= 10) {
            this.lastWaterEscapeNavTick = Main.currentTick;
            let ux = Math.cos(this.roamAngle);
            let uz = Math.sin(this.roamAngle);
            if (flowVec.strength > 0.05) {
                ux = -flowVec.z;
                uz = flowVec.x;
            }
            const sx = bLoc.x + ux * 6;
            const sz = bLoc.z + uz * 6;
            try {
                this.bot.moveToLocation({ x: sx, y: bLoc.y + 0.6, z: sz }, { speed: 1.0 });
                this.bot.jump();
                this.pushSwim(ux * 0.28, headSubmerged ? 0.36 : 0.18, uz * 0.28);
            } catch {}
        }
        return true;
    }
};
