package io.github.profetgit.mobreactions.mixin;

import io.github.profetgit.mobreactions.react.Hits;
import net.minecraft.world.entity.monster.Creeper;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

// A creeper killed with its fuse lit keeps the last swelling, so its body would lie there blown up and flashing white.
@Mixin(Creeper.class)
public abstract class CreeperMixin {
    @Inject(method = "getSwelling", at = @At("HEAD"), cancellable = true)
    private void mobreactions$dead(float partialTick, CallbackInfoReturnable<Float> cir) {
        if (Hits.dying((Creeper) (Object) this)) cir.setReturnValue(0F);
    }
}
