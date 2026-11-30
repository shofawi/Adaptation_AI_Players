class V3 {
    constructor(x = 0, y = 0, z = 0) {
        this.x = Number(x) || 0;
        this.y = Number(y) || 0;
        this.z = Number(z) || 0;
    }

    static fromEntity(entity) {
        const l = entity?.location || { x: 0, y: 0, z: 0 };
        return new V3(l.x, l.y, l.z);
    }

    distance(other) {
        if (!other) return Infinity;
        const dx = this.x - (other.x || 0);
        const dy = this.y - (other.y || 0);
        const dz = this.z - (other.z || 0);
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
}

export default V3;
