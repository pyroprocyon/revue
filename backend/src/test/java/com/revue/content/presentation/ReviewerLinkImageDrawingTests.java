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
    private static final int QUESTION_LEFT = 128;
    private static final int QUESTION_TOP = 176;
    private static final int QUESTION_RIGHT = 1072;
    private static final int QUESTION_BOTTOM = 536;
    private static final int CARD_RIGHT = 1132;
    private static final int CARD_BOTTOM = 578;
    private static final int NAME_LEFT = 206;
    private static final int NAME_TOP = 98;
    private static final int NAME_RIGHT = 400;
    private static final int NAME_BOTTOM = 162;
    private static final int DARK = 0x60;
    private static final int COLOR_TOLERANCE = 6;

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
        var blankCard = drawing.draw("");
        for (String question : new String[] {"Bakit? ".repeat(200) + "Supercalifragilisticexpialidocious".repeat(10),
            "Tres \u00A0 pa \u2009 rin\u00A0\u00A0 ba? ".repeat(40)}) {
            var image = drawing.draw(question);

            assertThat(darkPixelsInQuestionArea(image)).isPositive();
            assertThat(darkPixels(image, QUESTION_LEFT, QUESTION_BOTTOM + 4, QUESTION_RIGHT, CARD_BOTTOM)).isZero();
            assertThat(darkPixels(image, QUESTION_RIGHT + 4, QUESTION_TOP, CARD_RIGHT, QUESTION_BOTTOM))
                .isEqualTo(darkPixels(blankCard, QUESTION_RIGHT + 4, QUESTION_TOP, CARD_RIGHT, QUESTION_BOTTOM));
        }
    }

    @Test
    void theCardAndLogoSitOnTheVioletFrame() {
        var image = drawing.draw("");

        assertColor(image, 2, 400, 0x3638D9);
        assertColor(image, 1198, 315, 0x661CEF);
        assertColor(image, 600, 300, 0xFFFFFF);
        assertColor(image, 150, 125, 0x4B2BE3);
        assertThat(darkPixels(image, NAME_LEFT, NAME_TOP, NAME_RIGHT, NAME_BOTTOM)).isPositive();
    }

    private static void assertColor(BufferedImage image, int x, int y, int expected) {
        int actual = image.getRGB(x, y);
        for (int shift : new int[] {16, 8, 0}) {
            assertThat(actual >> shift & 0xFF).as("color #%06x at %d, %d", actual & 0xFFFFFF, x, y)
                .isCloseTo(expected >> shift & 0xFF, within(COLOR_TOLERANCE));
        }
    }

    @Test
    void theLogoUsesTheSamePetalsAsTheFavicon() throws Exception {
        String favicon = Files.readString(Path.of("../frontend/public/favicon.svg")).replaceAll(">\\s+<", "><");

        assertThat(favicon).contains(svg("coral", ReviewerLinkImageDrawing.CORAL_PETAL))
            .contains(svg("indigo", ReviewerLinkImageDrawing.INDIGO_PETAL));
    }

    private static String[] svg(String gradientId, ReviewerLinkImageDrawing.Petal petal) {
        String gradient = "id=\"%s\" gradientUnits=\"userSpaceOnUse\" x1=\"%s\" y1=\"%s\" x2=\"%s\" y2=\"%s\">"
            .formatted(
                gradientId,
                petal.gradientStart().x,
                petal.gradientStart().y,
                petal.gradientEnd().x,
                petal.gradientEnd().y);
        String stops = "<stop offset=\"0\" stop-color=\"#%06x\" /><stop offset=\"1\" stop-color=\"#%06x\" />"
            .formatted(petal.startColor().getRGB() & 0xFFFFFF, petal.endColor().getRGB() & 0xFFFFFF);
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
