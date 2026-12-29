package io.github.profetgit.mobreactions.react;

import io.github.profetgit.mobreactions.compat.Emf;
import io.github.profetgit.mobreactions.mixin.ModelPartAccessor;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.WeakHashMap;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.TamableAnimal;
import net.minecraft.world.entity.animal.fox.Fox;
import net.minecraft.world.entity.animal.panda.Panda;
import net.minecraft.world.entity.animal.polarbear.PolarBear;
import org.joml.Matrix4f;
import org.joml.Vector3f;

/**
 * The standing pose of a four-legged mob, creeper or spider as a model pack (Entity Model Features, e.g. Fresh Animations)
 * draws it, per model root. The pack re-rigs the mob (Fresh Animations' cow legs pivot at the hoof; a panda's and a
 * spider's legs, every head and every tail are parts of its own under the body) and layers its own jump, fall and hurt
 * poses on top of a reaction: the body tipped up to 45° in the air and the legs swung about their hooves, off the body.
 * So while a mob stands calm and unhurt, the pack's pose of body and legs is kept here, and a reaction eases them to it
 * (Pose.calmPack). Heads and tails are left alone: they look around, graze and wag while standing. The drawn proportions
 * measured from the pose replace the rest-pose measurement, which can't see the pack's parts (Quad).
 */
public final class Neutral {
    private static final long REFRESH_NANOS = 500_000_000L;

    /** One part's pose {x, y, z, xRot, yRot, zRot} by its name under its parent. */
    private record Node(String key, float[] pose, List<Node> kids) {
    }

    private record Stand(long at, List<Node> parts, Quad quad) {
    }

    private static final Map<ModelPart, Stand> STANDS = new WeakHashMap<>();

    private Neutral() {
    }

    /** The pack finished animating this root for e, with no reaction playing. */
    public static void record(ModelPart root, LivingEntity e) {
        Rig rig = Rig.of(e);
        if (rig != Rig.QUADRUPED && rig != Rig.PET && rig != Rig.CREEPER && rig != Rig.SPIDER) return;
        if (!e.onGround() || e.hurtTime > 0 || !e.isAlive() || e.isPassenger() || e.walkAnimation.speed() > 0.02F || !standing(e)) return;
        long now = System.nanoTime();
        Stand was = STANDS.get(root);
        if (was != null && now - was.at < REFRESH_NANOS) return;
        List<Node> parts = new ArrayList<>();
        for (Map.Entry<String, ModelPart> k : kids(root).entrySet()) {
            if (k.getKey().equals("body") || k.getKey().contains("leg")) parts.add(node(k.getKey(), k.getValue()));
        }
        Quad quad = was != null ? was.quad : rig == Rig.QUADRUPED || rig == Rig.PET ? measure(root) : null;
        STANDS.put(root, new Stand(now, parts, quad));
    }

    /** On its feet: not sitting, lying, crouching, rolling, pouncing or reared up. */
    private static boolean standing(LivingEntity e) {
        if (e.getPose() != net.minecraft.world.entity.Pose.STANDING) return false;
        if (e instanceof TamableAnimal t && t.isInSittingPose()) return false;
        if (e instanceof Fox f) return !f.isSitting() && !f.isSleeping() && !f.isCrouching() && !f.isPouncing() && !f.isFaceplanted();
        if (e instanceof Panda p) return !p.isSitting() && !p.isOnBack() && !p.isRolling();
        return !(e instanceof PolarBear b && b.isStanding());
    }

    private static Map<String, ModelPart> kids(ModelPart p) {
        return ((ModelPartAccessor) (Object) p).mobreactions$children();
    }

    private static Node node(String key, ModelPart p) {
        List<Node> kids = new ArrayList<>();
        for (Map.Entry<String, ModelPart> k : kids(p).entrySet()) {
            if (!headOrTail(k.getKey())) kids.add(node(k.getKey(), k.getValue()));
        }
        return new Node(key, new float[] {p.x, p.y, p.z, p.xRot, p.yRot, p.zRot}, kids);
    }

    private static boolean headOrTail(String key) {
        return key.contains("head") || key.contains("tail");
    }

    /** Eases body and legs to the calm standing pose, k = 0 (the pack's pose) to 1. False when none is known yet. */
    static boolean ease(ModelPart root, float k) {
        Stand s = STANDS.get(root);
        if (s == null) return false;
        if (k > 0) ease(root, s.parts, k);
        return true;
    }

    private static void ease(ModelPart parent, List<Node> nodes, float k) {
        Map<String, ModelPart> kids = kids(parent);
        for (Node n : nodes) {
            ModelPart p = kids.get(n.key);
            if (p == null) continue;
            p.x += (n.pose[0] - p.x) * k;
            p.y += (n.pose[1] - p.y) * k;
            p.z += (n.pose[2] - p.z) * k;
            p.xRot += (n.pose[3] - p.xRot) * k;
            p.yRot += (n.pose[4] - p.yRot) * k;
            p.zRot += (n.pose[5] - p.zRot) * k;
            ease(p, n.kids, k);
        }
    }

    /** The proportions a pack draws this animal with, or null when nothing was seen of it (or it isn't a pack's). */
    static Quad quad(ModelPart root) {
        Stand s = STANDS.get(root);
        return s == null ? null : s.quad;
    }

    /** The four legs that are drawn (hind right, hind left, front right, front left): Fresh Animations' panda has its own. */
    static ModelPart[] legs(ModelPart root) {
        ModelPart[] legs = new ModelPart[4];
        for (int i = 0; i < 4; i++) {
            legs[i] = kids(root).get(Quad.LEGS[i]);
            ModelPart own = Emf.drawn(root, legs[i], PANDA_LEGS[i]);
            if (own != null) legs[i] = own;
        }
        return legs;
    }

    private static final String[] PANDA_LEGS = {"right_leg", "left_leg", "right_arm", "left_arm"};

    /** Belly, flank and leg centre as drawn now (the same values Quad measures from vanilla's rest pose). */
    static Quad measure(ModelPart root) {
        float[] body = new float[] {Float.MAX_VALUE, -Float.MAX_VALUE, Float.MAX_VALUE, -Float.MAX_VALUE};
        ModelPart torso = kids(root).get("body");
        if (torso == null) return null;
        bounds(torso, new Matrix4f(), body, true);
        if (body[0] > body[1]) return null;
        float halfWidth = Math.max(Math.abs(body[0]), Math.abs(body[1])), z = 0;
        Vector3f j = new Vector3f();
        for (ModelPart leg : legs(root)) {
            if (leg == null) return null;
            Matrix4f above = new Matrix4f();
            above(root, leg, above);
            float[] l = new float[] {Float.MAX_VALUE, -Float.MAX_VALUE, Float.MAX_VALUE, -Float.MAX_VALUE};
            bounds(leg, above, l, false);
            if (l[0] <= l[1]) halfWidth = Math.max(halfWidth, Math.max(Math.abs(l[0]), Math.abs(l[1])));
            Pose.joint(leg, j);
            place(leg, above).transformPosition(j);
            z += j.z;
        }
        float belly = 24 - body[3];
        return belly > 0.5F ? new Quad(belly, halfWidth, z / 4) : null;
    }

    private static Matrix4f place(ModelPart p, Matrix4f parent) {
        return new Matrix4f(parent).translate(p.x, p.y, p.z).rotateZYX(p.zRot, p.yRot, p.xRot).scale(p.xScale, p.yScale, p.zScale);
    }

    /** The placement of everything above {@code target}, from {@code at} down. */
    private static boolean above(ModelPart at, ModelPart target, Matrix4f out) {
        for (ModelPart c : kids(at).values()) {
            if (c == target) return true;
            Matrix4f m = place(c, out);
            if (above(c, target, m)) {
                out.set(m);
                return true;
            }
        }
        return false;
    }

    /** Grows {minX, maxX, minY, maxY} (model px) by the visible boxes under p, drawn with p's current transforms. */
    private static void bounds(ModelPart p, Matrix4f parent, float[] out, boolean trunk) {
        if (!p.visible) return;
        Matrix4f m = place(p, parent);
        Vector3f v = new Vector3f();
        if (!p.skipDraw) {
            for (ModelPart.Cube c : ((ModelPartAccessor) (Object) p).mobreactions$cubes()) {
                for (int i = 0; i < 8; i++) {
                    v.set((i & 1) == 0 ? c.minX : c.maxX, (i & 2) == 0 ? c.minY : c.maxY, (i & 4) == 0 ? c.minZ : c.maxZ);
                    m.transformPosition(v);
                    out[0] = Math.min(out[0], v.x);
                    out[1] = Math.max(out[1], v.x);
                    out[2] = Math.min(out[2], v.y);
                    out[3] = Math.max(out[3], v.y);
                }
            }
        }
        for (Map.Entry<String, ModelPart> c : kids(p).entrySet()) {
            // the trunk's own boxes only: a pack hangs the head, the tail and (a panda's) legs off the body
            if (trunk && (headOrTail(c.getKey()) || c.getKey().contains("legs") || c.getKey().contains("udder"))) continue;
            bounds(c.getValue(), m, out, trunk);
        }
    }
}
