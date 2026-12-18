package com.revue.content.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class ReviewerLinkImageDrawingTests {
    private static final int QUESTION_LEFT = 316;
    private static final int QUESTION_TOP = 178;
    private static final int QUESTION_RIGHT = 884;
    private static final int QUESTION_BOTTOM = 522;
    private static final int DARK = 0x60;

    private final ReviewerLinkImageDrawing drawing = ReviewerLinkImageDrawing.bundled();

    @Test
    void theImageIsLinkPreviewSizedJpeg() throws Exception {
        var image = ImageIO.read(new ByteArrayInputStream(drawing.jpeg("Sa Bohol lang ba may tarsier?")));

        assertThat(image.getWidth()).isEqualTo(1200);
        assertThat(image.getHeight()).isEqualTo(630);
    }

    @Test
    void theQuestionIsDrawnOnTheCardAndOnlyEmojiLeaveTheCardBlank() {
        assertThat(darkPixelsInQuestionArea(drawing.draw("Sa Bohol lang ba may tarsier?"))).isPositive();
        assertThat(darkPixelsInQuestionArea(drawing.draw("🏀🏀 🌧️"))).isZero();
    }

    @Test
    void mathPesoAndAccentsAreKeptAndOnlyEmojiAreLeftOut() {
        String combiningAcute = Character.toString(0x0301);

        assertThat(drawing.displayable("Cafe" + combiningAcute + ": ₱80, H₂O, √9 ≤ π → Ω 🏀 ok"))
            .isEqualTo("Café: ₱80, H₂O, √9 ≤ π → Ω ok");
    }

    @Test
    void veryLongQuestionsStayInsideTheCard() {
        for (String question : new String[] {"Bakit? ".repeat(200) + "Supercalifragilisticexpialidocious".repeat(10),
            "Tres \u00A0 pa \u2009 rin\u00A0\u00A0 ba? ".repeat(40)}) {
            var image = drawing.draw(question);

            assertThat(darkPixelsInQuestionArea(image)).isPositive();
            assertThat(darkPixels(image, QUESTION_LEFT, QUESTION_BOTTOM + 4, QUESTION_RIGHT, 570)).isZero();
            assertThat(darkPixels(image, QUESTION_RIGHT + 4, QUESTION_TOP, 940, QUESTION_BOTTOM)).isZero();
        }
    }

    @Test
    void theIconTileMatchesTheBrandTileTheFaviconIsDrawnWith() throws Exception {
        var tile = new JsonMapper().readTree(Files.readString(Path.of("../frontend/scripts/brand-tile.json")));
        var stops = tile.get("gradientStops");

        assertThat(tile.get("cornerRadius").asDouble()).isCloseTo(ReviewerLinkImageDrawing.TILE_CORNER, within(1e-6));
        assertThat(tile.get("gradientAngle").asDouble()).isEqualTo(ReviewerLinkImageDrawing.TILE_GRADIENT_DEGREES);
        assertThat(stops.size()).isEqualTo(ReviewerLinkImageDrawing.TILE_GRADIENT_COLORS.length);
        for (int stop = 0; stop < stops.size(); stop++) {
            assertThat(stops.get(stop).get("offset").asDouble()).as("stop %d", stop)
                .isCloseTo(ReviewerLinkImageDrawing.TILE_GRADIENT_FRACTIONS[stop], within(1e-6));
            assertThat(rgb(stops.get(stop).get("color").asString())).as("stop %d", stop)
                .isEqualTo(ReviewerLinkImageDrawing.TILE_GRADIENT_COLORS[stop].getRGB() & 0xFFFFFF);
        }
        assertThat(rgb(tile.get("ring").get("color").asString()))
            .isEqualTo(ReviewerLinkImageDrawing.INDIGO.getRGB() & 0xFFFFFF);
        assertThat(tile.get("ring").get("opacity").asDouble())
            .isCloseTo(ReviewerLinkImageDrawing.RING_OPACITY, within(1e-6));
    }

    private static int rgb(String cssHex) {
        String hex = cssHex.substring(1);
        if (hex.length() == 3) {
            hex = hex.replaceAll("(.)", "$1$1");
        }
        return Integer.parseInt(hex, 16);
    }

    @Test
    void theIconUsesTheSamePetalsAsTheFavicon() throws Exception {
        String favicon = Files.readString(Path.of("../frontend/public/favicon.svg")).replaceAll(">\\s+<", "><");

        assertThat(favicon).contains(svg("coral", ReviewerLinkImageDrawing.CORAL_PETAL))
            .contains(svg("indigo", ReviewerLinkImageDrawing.INDIGO_PETAL));
    }

    private static String[] svg(String gradientId, ReviewerLinkImageDrawing.Petal petal) {
        String gradient = "id=\"%s\" gradientUnits=\"userSpaceOnUse\" x1=\"%s\" y1=\"%s\" x2=\"%s\" y2=\"%s\">"
            .formatted(
                gradientId,
                petal.gradientTopX(),
                ReviewerLinkImageDrawing.PETAL_GRADIENT_TOP,
                petal.gradientBottomX(),
                ReviewerLinkImageDrawing.PETAL_GRADIENT_BOTTOM);
        String stops = "<stop offset=\"0\" stop-color=\"#%06x\" /><stop offset=\"1\" stop-color=\"#%06x\" />"
            .formatted(petal.top().getRGB() & 0xFFFFFF, petal.bottom().getRGB() & 0xFFFFFF);
        String path = "d=\"%s\" fill=\"url(#%s)\" transform=\"rotate(%.0f %s 17.9185)\""
            .formatted(petal.path(), gradientId, petal.degrees(), petal.pivotX());
        return new String[] {gradient + stops, path};
    }

    private static long darkPixelsInQuestionArea(BufferedImage image) {
        return darkPixels(image, QUESTION_LEFT, QUESTION_TOP, QUESTION_RIGHT, QUESTION_BOTTOM);
    }

    private static long darkPixels(BufferedImage image, int left, int top, int right, int bottom) {
        long dark = 0;
        for (int y = top; y < bottom; y++) {
            for (int x = left; x < right; x++) {
                int green = (image.getRGB(x, y) >> 8) & 0xFF;
                if (green < DARK) {
                    dark++;
                }
            }
        }
        return dark;
    }
}
