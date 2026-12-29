package io.github.profetgit.mobreactions.demo;

import com.mojang.blaze3d.pipeline.RenderTarget;
import com.mojang.blaze3d.platform.NativeImage;
import java.util.function.Consumer;

// Screenshot.takeScreenshot returned the image before 1.21.5 and takes a callback since.
final class DemoCompat {
    private DemoCompat() {
    }

    static void screenshot(RenderTarget target, Consumer<NativeImage> then) {
        //? if >=1.21.5 {
        net.minecraft.client.Screenshot.takeScreenshot(target, then);
        //?} else {
        /*then.accept(net.minecraft.client.Screenshot.takeScreenshot(target));
        *///?}
    }

    /** Before 1.20.5 items have no components and entity data uses the old tag names. */
    static String command(String c) {
        //? if >=1.20.5 {
        return c;
        //?} else {
        /*return c.replace("count:1}", "Count:1b}")
            .replace("CustomName:\"cam\"", "CustomName:'\"cam\"'")
            .replace("minecraft:stick", "minecraft:stone_button")
            .replace(",attributes:[", ",Attributes:[")
            .replaceAll("\\{id:(\"minecraft:generic\\.\\w+\"),base:", "{Name:$1,Base:")
            .replace("active_effects:[{id:\"minecraft:resistance\",amplifier:4,duration:-1,show_particles:0b}]", "ActiveEffects:[{Id:11,Amplifier:4b,Duration:-1,ShowParticles:0b}]")
            .replaceAll("carved_pumpkin\\[.*", "carved_pumpkin")
            .replace("minecraft:generic.movement_speed base reset", "minecraft:generic.movement_speed base set 0.23");
        *///?}
    }
}
