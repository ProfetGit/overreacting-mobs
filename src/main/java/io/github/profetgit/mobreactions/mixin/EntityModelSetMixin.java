package io.github.profetgit.mobreactions.mixin;

//? if <1.21.2 {
/*import com.llamalad7.mixinextras.injector.wrapmethod.WrapMethod;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import io.github.profetgit.mobreactions.react.Roots;
import net.minecraft.client.model.geom.EntityModelSet;
import net.minecraft.client.model.geom.ModelLayerLocation;
import net.minecraft.client.model.geom.ModelPart;
import org.spongepowered.asm.mixin.Mixin;

// See ModelRootMixin. Around the whole method: Entity Model Features returns its own root from an injector of its own,
// which skips any injector after it.
@Mixin(EntityModelSet.class)
public abstract class EntityModelSetMixin {
    @WrapMethod(method = "bakeLayer")
    private ModelPart mobreactions$baked(ModelLayerLocation layer, Operation<ModelPart> bake) {
        ModelPart root = bake.call(layer);
        Roots.lastBaked = root;
        return root;
    }
}
*///?}
//? if >=1.21.2 {
import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;

// Models have root() since 1.21.2: nothing to do.
@Mixin(Minecraft.class)
public abstract class EntityModelSetMixin {
}
//?}
