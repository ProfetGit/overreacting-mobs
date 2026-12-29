package io.github.profetgit.mobreactions.anim;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.io.Reader;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/** The mod's clip player must read every clip exactly as the clip lab does (dev/anim/clips/reference, written by its bake). */
class ClipTest {
    static final Path ROOT = Path.of(System.getProperty("mr.root", "."));
    static final Path CLIPS = ROOT.resolve("src/main/resources/assets/mobreactions/reactions"), REFERENCE = ROOT.resolve("dev/anim/clips/reference");
    static final String[] RIGS = {"humanoid", "villager", "quadruped", "spider", "creeper", "enderman", "pet", "golem"};

    static JsonObject reference(String rig) {
        try (Reader r = Files.newBufferedReader(REFERENCE.resolve(rig + ".json"))) {
            return JsonParser.parseReader(r).getAsJsonObject();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    static Stream<String> clips() {
        return Stream.of(RIGS).flatMap(rig -> reference(rig).keySet().stream().map(n -> rig + "/" + n)).sorted();
    }

    @Test
    void everyClipHasAReference() throws Exception {
        for (String rig : RIGS) {
            try (Stream<Path> files = Files.list(CLIPS.resolve(rig))) {
                Set<String> names = files.map(p -> p.getFileName().toString().replace(".json", "")).collect(Collectors.toSet());
                assertEquals(names, reference(rig).keySet(), rig);
            }
        }
    }

    @ParameterizedTest
    @MethodSource("clips")
    void readsLikeTheLab(String id) throws Exception {
        String rig = id.substring(0, id.indexOf('/')), name = id.substring(id.indexOf('/') + 1);
        Clip clip;
        try (Reader r = Files.newBufferedReader(CLIPS.resolve(id + ".json"))) {
            clip = Clip.parse(r);
        }
        assertEquals(name, clip.name);
        JsonArray samples = reference(rig).getAsJsonArray(name);
        assertFalse(samples.isEmpty());
        float[] out = new float[3];
        for (JsonElement el : samples) {
            JsonObject s = el.getAsJsonObject();
            float t = s.get("t").getAsFloat();
            for (Map.Entry<String, JsonElement> e : s.entrySet()) {
                String key = e.getKey(), at = id + " " + key + " at tick " + t;
                if (key.equals("t")) continue;
                if (key.equals("walk")) {
                    assertEquals(e.getValue().getAsFloat(), clip.walk(t), 2e-3f, at);
                } else if (key.startsWith("event.")) {
                    assertEquals(e.getValue().getAsFloat(), clip.step(key.substring(6), t), at);
                } else {
                    int dot = key.indexOf('.');
                    clip.sample(key.substring(0, dot), Clip.Channel.valueOf(key.substring(dot + 1).toUpperCase(java.util.Locale.ROOT)), t, out);
                    for (int a = 0; a < 3; a++) assertEquals(e.getValue().getAsJsonArray().get(a).getAsFloat(), out[a], 5e-3f, at + "[" + a + "]");
                }
            }
        }
    }
}
