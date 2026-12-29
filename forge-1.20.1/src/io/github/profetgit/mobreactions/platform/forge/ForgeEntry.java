package io.github.profetgit.mobreactions.platform.forge;

import io.github.profetgit.mobreactions.MobReactions;
import net.minecraftforge.api.distmarker.Dist;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.loading.FMLEnvironment;

@Mod(MobReactions.MOD_ID)
public final class ForgeEntry {
    public ForgeEntry() {
        if (FMLEnvironment.dist == Dist.CLIENT) MobReactions.init("forge");
    }
}
