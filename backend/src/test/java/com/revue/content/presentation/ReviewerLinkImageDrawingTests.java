package com.revue.content.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class ReviewerLinkImageDrawingTests {
    private static final int WIDTH = 1200;
    private static final int HEIGHT = 630;
    private static final int QUESTION_LEFT = 92;
    private static final int QUESTION_TOP = 152;
    private static final int QUESTION_RIGHT = 1108;
    private static final int QUESTION_BOTTOM = 576;
    private static final int NAME_LEFT = 182;
    private static final int NAME_TOP = 58;
    private static final int NAME_RIGHT = 380;
    private static final int NAME_BOTTOM = 134;
    private static final int BRIGHTER_THAN_THE_STAGE_LIGHT = 0xA0;
    private static final int COLOR_TOLERANCE = 6;

    private final ReviewerLinkImageDrawing drawing = ReviewerLinkImageDrawing.bundled();

    @Test
    void theImageIsLinkPreviewSizedJpeg() throws Exception {
        var image = ImageIO.read(new ByteArrayInputStream(drawing.jpeg("Sa Bohol lang ba may tarsier?")));

        assertThat(image.getWidth()).isEqualTo(1200);
        assertThat(image.getHeight()).isEqualTo(630);
    }

    @Test
    void theQuestionIsDrawnOnTheStageAndOnlyEmojiLeaveTheStageBlank() {
        assertThat(questionPixels(drawing.draw("Sa Bohol lang ba may tarsier?"))).isPositive();
        assertThat(questionPixels(drawing.draw("🏀🏀 🌧️"))).isZero();
    }

    @Test
    void mathPesoAndAccentsAreKeptAndOnlyEmojiAreLeftOut() {
        String combiningAcute = Character.toString(0x0301);

        assertThat(drawing.displayable("Cafe" + combiningAcute + ": ₱80, H₂O, √9 ≤ π → Ω 🏀 ok"))
            .isEqualTo("Café: ₱80, H₂O, √9 ≤ π → Ω ok");
    }

    @Test
    void veryLongQuestionsKeepTheMarginsClear() {
        for (String question : new String[] {"Bakit? ".repeat(200) + "Supercalifragilisticexpialidocious".repeat(10),
            "Tres \u00A0 pa \u2009 rin\u00A0\u00A0 ba? ".repeat(40)}) {
            var image = drawing.draw(question);

            assertThat(questionPixels(image)).isPositive();
            assertThat(textPixels(image, 0, QUESTION_BOTTOM + 4, WIDTH, HEIGHT)).isZero();
            assertThat(textPixels(image, QUESTION_RIGHT + 4, 0, WIDTH, HEIGHT)).isZero();
        }
    }

    @Test
    void theLogoSitsOnTheDarkStageLitFromTheTopRight() {
        var image = drawing.draw("");

        assertColor(image, 2, 628, 0x141416);
        assertColor(image, 600, 600, 0x141416);
        assertColor(image, 1180, 10, 0x383D71);
        assertColor(image, 1077, 50, 0x3B3F6B);
        assertColor(image, 118, 90, 0x6049FF);
        assertThat(textPixels(image, NAME_LEFT, NAME_TOP, NAME_RIGHT, NAME_BOTTOM)).isPositive();
    }

    private static void assertColor(BufferedImage image, int x, int y, int expected) {
        int actual = image.getRGB(x, y);
        for (int shift : new int[] {16, 8, 0}) {
            assertThat(actual >> shift & 0xFF).as("color #%06x at %d, %d", actual & 0xFFFFFF, x, y)
                .isCloseTo(expected >> shift & 0xFF, within(COLOR_TOLERANCE));
        }
    }

    @Test
    void theLogoUsesTheFaviconPetalsInTheColorsForDarkPages() throws Exception {
        String favicon = Files.readString(Path.of("../frontend/public/favicon.svg"));
        String theme = Files.readString(Path.of("../frontend/src/theme.css"));
        String darkTheme = theme.substring(theme.indexOf("@variant dark"));

        assertThat(favicon).contains(shape("coral", ReviewerLinkImageDrawing.CORAL_PETAL))
            .contains(shape("indigo", ReviewerLinkImageDrawing.INDIGO_PETAL));
        assertThat(darkTheme).contains(colors("coral", ReviewerLinkImageDrawing.CORAL_PETAL))
            .contains(colors("indigo", ReviewerLinkImageDrawing.INDIGO_PETAL));
    }

    private static String[] shape(String gradientId, ReviewerLinkImageDrawing.Petal petal) {
        String gradient = "id=\"%s\" gradientUnits=\"userSpaceOnUse\" x1=\"%s\" y1=\"%s\" x2=\"%s\" y2=\"%s\">"
            .formatted(
                gradientId,
                petal.gradientStart().x,
                petal.gradientStart().y,
                petal.gradientEnd().x,
                petal.gradientEnd().y);
        String path = "d=\"%s\" fill=\"url(#%s)\" transform=\"rotate(%.0f %s 17.9185)\""
            .formatted(petal.path(), gradientId, petal.degrees(), petal.pivotX());
        return new String[] {gradient, path};
    }

    private static String[] colors(String half, ReviewerLinkImageDrawing.Petal petal) {
        return new String[] {"--logo-%s-start: #%06x;".formatted(half, petal.startColor().getRGB() & 0xFFFFFF),
            "--logo-%s-end: #%06x;".formatted(half, petal.endColor().getRGB() & 0xFFFFFF)};
    }

    private static long questionPixels(BufferedImage image) {
        return textPixels(image, QUESTION_LEFT, QUESTION_TOP, QUESTION_RIGHT, QUESTION_BOTTOM);
    }

    private static long textPixels(BufferedImage image, int left, int top, int right, int bottom) {
        long text = 0;
        for (int y = top; y < bottom; y++) {
            for (int x = left; x < right; x++) {
                int green = (image.getRGB(x, y) >> 8) & 0xFF;
                if (green > BRIGHTER_THAN_THE_STAGE_LIGHT) {
                    text++;
                }
            }
        }
        return text;
    }
}
