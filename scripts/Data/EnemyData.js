import { TicksPerSecond } from "@minecraft/server";

class EnemyData {}
EnemyData.EnemyFamilies = ["monster", "panda_aggressive", "hoglin"];
EnemyData.ProtectedTypes = ["minecraft:wolf"];
EnemyData.EnemyTag = "aaip:enemy";
EnemyData.ProtectedTag = "aaip:protected";
EnemyData.EnemySearchRadius = 20;
EnemyData.HuntTag = "aaip:hunt";
EnemyData.MaxTempDistance = 8;
EnemyData.TemptCheckInterval = 2 * TicksPerSecond;

export default EnemyData;
