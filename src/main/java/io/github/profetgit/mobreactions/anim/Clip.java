package io.github.profetgit.mobreactions.anim;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.Reader;
import java.util.HashMap;
import java.util.Map;

/**
 * One animation, baked by the clip lab (dev/anim/lab): every channel is a row of evenly spaced samples, {@code rate} per
 * game tick, in degrees, px and scale factors. Sampling runs a monotone cubic through them, so motion stays smooth between
 * the samples and never overshoots a pose that is held (engine.js reader() is the same curve; ClipTest compares the two).
 */
public final class Clip {
    public enum Channel { ROT, POS, SCALE }

    private static final float[][] NO_EVENTS = {};

    public final String name;
    public final float length;
    public final float land;
    /** Death clips: where the head ends up, as a rig-frame direction (x = the mob's right, z = its back), or null. */
    public final float[] lie;
    /** Death clips: the tick the body is down (lying or in its heap) and its height then in blocks; -1 when not given. */
    public final float down, rest;
    private final float rate;
    private final Map<String, float[][]> bones = new HashMap<>();
    private final float[] walk;
    private final Map<String, float[][]> events = new HashMap<>();

    private Clip(JsonObject o) {
        name = o.get("name").getAsString();
        length = o.get("length").getAsFloat();
        land = num(o, "land");
        lie = o.has("lie") ? floats(o.getAsJsonArray("lie")) : null;
        down = num(o, "down");
        rest = num(o, "rest");
        rate = o.get("rate").getAsFloat();
        for (Map.Entry<String, JsonElement> b : o.getAsJsonObject("bones").entrySet()) {
            JsonObject c = b.getValue().getAsJsonObject();
            bones.put(b.getKey(), new float[][] {row(c, "rot"), row(c, "pos"), row(c, "scale")});
        }
        walk = row(o, "walk");
        for (Map.Entry<String, JsonElement> e : o.getAsJsonObject("events").entrySet()) {
            JsonArray a = e.getValue().getAsJsonArray();
            float[][] keys = new float[a.size()][];
            for (int i = 0; i < keys.length; i++) keys[i] = floats(a.get(i).getAsJsonArray());
            events.put(e.getKey(), keys);
        }
    }

    public static Clip parse(Reader reader) {
        return new Clip(JsonParser.parseReader(reader).getAsJsonObject());
    }

    private static float num(JsonObject o, String key) {
        return o.has(key) ? o.get(key).getAsFloat() : -1;
    }

    private static float[] row(JsonObject o, String key) {
        return o.has(key) ? floats(o.getAsJsonArray(key)) : null;
    }

    private static float[] floats(JsonArray a) {
        float[] v = new float[a.size()];
        for (int i = 0; i < v.length; i++) v[i] = a.get(i).getAsFloat();
        return v;
    }

    /** The steps of an event track ({tick, value} each, in order): the iron golem's dust, the face, the crossed arms. */
    public float[][] events(String track) {
        return events.getOrDefault(track, NO_EVENTS);
    }

    /** The value a step track holds at tick {@code t}; 0 before its first step or without the track. */
    public float step(String track, float t) {
        float v = 0;
        for (float[] k : events(track)) if (t >= k[0]) v = k[1];
        return v;
    }

    /** How much of vanilla's own walk shows at tick {@code t}, 0 to 1. */
    public float walk(float t) {
        return walk == null ? 1 : Math.clamp(eval(walk, 1, 0, t * rate), 0F, 1F);
    }

    /** Writes the channel's value at tick {@code t} into {@code out}; channels that don't move give 0 (or 1 for scale). */
    public void sample(String bone, Channel ch, float t, float[] out) {
        float[][] b = bones.get(bone);
        float[] v = b == null ? null : b[ch.ordinal()];
        for (int a = 0; a < 3; a++) out[a] = v == null ? ch == Channel.SCALE ? 1 : 0 : eval(v, 3, a, t * rate);
    }

    /** Row {@code a} of {@code n} interleaved ones at sample position {@code x}; the ends hold. */
    private static float eval(float[] v, int n, int a, float x) {
        int last = v.length / n - 1;
        if (!(x > 0) || last == 0) return v[a];
        if (x >= last) return v[last * n + a];
        int i = (int) x;
        float u = x - i, p = v[i * n + a], q = v[(i + 1) * n + a], d = q - p;
        float m0 = tangent(p - v[Math.max(i - 1, 0) * n + a], d), m1 = tangent(d, v[Math.min(i + 2, last) * n + a] - q);
        float u2 = u * u, u3 = u2 * u;
        return (2 * u3 - 3 * u2 + 1) * p + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * q + (u3 - u2) * m1;
    }

    /** The slope through a sample between two steps: their harmonic mean, level where the motion turns or stops. */
    private static float tangent(float before, float after) {
        return before * after > 0 ? 2 * before * after / (before + after) : 0;
    }
}
