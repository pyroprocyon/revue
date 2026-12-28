package com.revue.content.presentation;

import java.awt.Color;
import java.awt.Font;
import java.awt.FontFormatException;
import java.awt.Graphics2D;
import java.awt.LinearGradientPaint;
import java.awt.MultipleGradientPaint;
import java.awt.RadialGradientPaint;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.font.FontRenderContext;
import java.awt.font.LineBreakMeasurer;
import java.awt.font.TextAttribute;
import java.awt.font.TextLayout;
import java.awt.geom.AffineTransform;
import java.awt.geom.Arc2D;
import java.awt.geom.Path2D;
import java.awt.geom.Point2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.text.AttributedString;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Scanner;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.stream.MemoryCacheImageOutputStream;

/**
 * Draws a reviewer's 1200 × 630 link image: a dark stage lit from the top right corner, with the Revue logo and name
 * above a teaser question. The site's own share pictures stand on the same stage, drawn by
 * {@code frontend/scripts/share-stage.svg}. The question shrinks from 96 to 52 pixels to fit, then ends with an
 * ellipsis. Characters the typeface can't draw, such as emoji, are left out.
 *
 * <p>Everything but the question comes from a PNG of {@link #drawBackground(Font)}, which the build draws. Loading it
 * makes the first image after a restart about 0.7 seconds faster on the instance's 0.15 CPU than drawing it.
 */
final class ReviewerLinkImageDrawing {
    private static final int WIDTH = PageMetadata.ShareImage.WIDTH;
    private static final int HEIGHT = PageMetadata.ShareImage.HEIGHT;
    static final String TYPEFACE_RESOURCE = "fonts/Inter-ExtraBold.ttf";
    static final String BACKGROUND_RESOURCE = "link-images/background.png";

    private static final Color STAGE = new Color(0x141416);
    private static final Color INK = Color.WHITE;
    private static final Point2D LIGHT = new Point2D.Float(1250, -50);
    private static final float LIGHT_REACH = 650;
    private static final float GLOW_HEIGHT = 500;
    private static final float[] GLOW_STOPS = {0, 0.3f, 0.58f, 0.8f, 1};
    private static final Color[] GLOW_COLORS = shades(0x6F7DFF, 0.496f, 0.304f, 0.112f, 0.032f, 0);
    private static final float[] RAY_STOPS = {0.12f, 0.5f, 0.9f};
    private static final Color[] RAY_COLORS = shades(0xAAB2FF, 0.16f, 0.064f, 0);
    private static final int RAYS = 18;
    private static final double WIDE_RAY_DEGREES = 9;
    private static final double THIN_RAY_DEGREES = 4;

    static final Petal CORAL_PETAL = new Petal(
        """
            M 22.1749 6.9185 \
            C 23.044622 6.9185 25.1349 6.9185 26.5549 8.3385 \
            C 27.9749 9.7585 27.9749 11.848778 27.9749 12.7185 \
            L 27.9749 23.1185 \
            C 27.9749 23.988222 27.9749 26.0785 26.5549 27.4985 \
            C 25.1349 28.9185 23.044622 28.9185 22.1749 28.9185 \
            L 18.7749 28.9185 \
            C 17.905178 28.9185 15.8149 28.9185 14.3949 27.4985 \
            C 12.9749 26.0785 12.9749 23.988222 12.9749 23.1185 \
            L 12.9749 12.7185 \
            C 12.9749 11.848778 12.9749 9.7585 14.3949 8.3385 \
            C 15.8149 6.9185 17.905178 6.9185 18.7749 6.9185 \
            Z""",
        45,
        20.4749,
        new Point2D.Float(18.42f, 19.36f),
        new Point2D.Float(29.23f, 11.79f),
        new Color(0xFF7A68),
        new Color(0xFF5577));
    static final Petal INDIGO_PETAL = new Petal(
        """
            M 17.2251 6.9185 \
            C 18.094822 6.9185 20.1851 6.9185 21.6051 8.3385 \
            C 23.0251 9.7585 23.0251 11.848778 23.0251 12.7185 \
            L 23.0251 23.1185 \
            C 23.0251 23.988222 23.0251 26.0785 21.6051 27.4985 \
            C 20.1851 28.9185 18.094822 28.9185 17.2251 28.9185 \
            L 13.8251 28.9185 \
            C 12.955378 28.9185 10.8651 28.9185 9.4451 27.4985 \
            C 8.0251 26.0785 8.0251 23.988222 8.0251 23.1185 \
            L 8.0251 12.7185 \
            C 8.0251 11.848778 8.0251 9.7585 9.4451 8.3385 \
            C 10.8651 6.9185 12.955378 6.9185 13.8251 6.9185 \
            Z""",
        -45,
        15.5251,
        new Point2D.Float(9.4f, 9.16f),
        new Point2D.Float(19.59f, 23.72f),
        new Color(0x4A56FF),
        new Color(0x7A3CFF));
    private static final float MARK_X = 92;
    private static final float MARK_Y = 58;
    private static final float MARK_SIZE = 76;
    private static final float HEART_INSET = 4;
    private static final float HEART_SIDE = 28;
    private static final float NAME_GAP = 14;
    private static final float NAME_SIZE = 64;
    private static final float NAME_TRACKING = -0.012f;

    private static final float TEXT_X = 92;
    private static final float TEXT_WIDTH = 1016;
    private static final float BODY_TOP = 152;
    private static final float BODY_BOTTOM = 576;
    private static final float LARGEST_QUESTION = 96;
    private static final float SMALLEST_QUESTION = 52;
    private static final float QUESTION_STEP = 2;
    private static final float LINE_HEIGHT = 1.1f;
    private static final float QUESTION_TRACKING = -0.022f;
    private static final String ELLIPSIS = "…";
    private static final float JPEG_QUALITY = 0.86f;

    /** One half of the favicon's heart, drawn upright and turned around a pivot, in the logo's colors for dark pages. */
    record Petal(
        String path,
        double degrees,
        double pivotX,
        Point2D.Float gradientStart,
        Point2D.Float gradientEnd,
        Color startColor,
        Color endColor) {
    }

    private final Font typeface;
    private final BufferedImage background;

    ReviewerLinkImageDrawing(Font typeface, BufferedImage background) {
        this.typeface = typeface;
        this.background = background;
    }

    static ReviewerLinkImageDrawing bundled() {
        return new ReviewerLinkImageDrawing(bundledTypeface(), bundledBackground());
    }

    static Font bundledTypeface() {
        try (InputStream font = resource(TYPEFACE_RESOURCE)) {
            return Font.createFont(Font.TRUETYPE_FONT, font);
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        } catch (FontFormatException ex) {
            throw new IllegalStateException("The bundled link image typeface can't be read", ex);
        }
    }

    static BufferedImage bundledBackground() {
        BufferedImage decoded;
        try (InputStream png = resource(BACKGROUND_RESOURCE)) {
            decoded = ImageIO.read(png);
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
        if (decoded == null || decoded.getWidth() != WIDTH || decoded.getHeight() != HEIGHT) {
            throw new IllegalStateException(
                "The bundled link image background isn't a " + WIDTH + " × " + HEIGHT + " PNG");
        }
        var background = new BufferedImage(WIDTH, HEIGHT, BufferedImage.TYPE_INT_RGB);
        var g = background.createGraphics();
        try {
            g.drawImage(decoded, 0, 0, null);
        } finally {
            g.dispose();
        }
        return background;
    }

    private static InputStream resource(String name) {
        var stream = ReviewerLinkImageDrawing.class.getClassLoader().getResourceAsStream(name);
        if (stream == null) {
            throw new IllegalStateException(name + " isn't built; run the Maven build");
        }
        return stream;
    }

    byte[] jpeg(String question) {
        var image = draw(question);
        var writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        var settings = writer.getDefaultWriteParam();
        settings.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        settings.setCompressionQuality(JPEG_QUALITY);
        var bytes = new ByteArrayOutputStream();
        try (var output = new MemoryCacheImageOutputStream(bytes)) {
            writer.setOutput(output);
            writer.write(null, new IIOImage(image, null, null), settings);
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    BufferedImage draw(String question) {
        var image = new BufferedImage(WIDTH, HEIGHT, BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        try {
            g.drawImage(background, 0, 0, null);
            smooth(g);
            drawQuestion(g, displayable(question));
        } finally {
            g.dispose();
        }
        return image;
    }

    static BufferedImage drawBackground(Font typeface) {
        var image = new BufferedImage(WIDTH, HEIGHT, BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        try {
            smooth(g);
            drawStage(g);
            drawMark(g, typeface);
        } finally {
            g.dispose();
        }
        return image;
    }

    private static void smooth(Graphics2D g) {
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, RenderingHints.VALUE_FRACTIONALMETRICS_ON);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
    }

    private static void drawStage(Graphics2D g) {
        g.setColor(STAGE);
        g.fillRect(0, 0, WIDTH, HEIGHT);

        var ellipse = AffineTransform.getTranslateInstance(LIGHT.getX(), LIGHT.getY());
        ellipse.scale(1, GLOW_HEIGHT / LIGHT_REACH);
        g.setPaint(
            new RadialGradientPaint(
                new Point2D.Float(),
                LIGHT_REACH,
                new Point2D.Float(),
                GLOW_STOPS,
                GLOW_COLORS,
                MultipleGradientPaint.CycleMethod.NO_CYCLE,
                MultipleGradientPaint.ColorSpaceType.SRGB,
                ellipse));
        g.fillRect(0, 0, WIDTH, HEIGHT);

        g.setPaint(new RadialGradientPaint(LIGHT, LIGHT_REACH, RAY_STOPS, RAY_COLORS));
        for (int ray = 0; ray < RAYS; ray++) {
            double degrees = ray % 2 == 0 ? WIDE_RAY_DEGREES : THIN_RAY_DEGREES;
            double middle = 90 + ray * 360.0 / RAYS;
            var beam = new Arc2D.Double(Arc2D.PIE);
            beam.setArcByCenter(LIGHT.getX(), LIGHT.getY(), LIGHT_REACH, middle - degrees / 2, degrees, Arc2D.PIE);
            g.fill(beam);
        }
    }

    private static Color[] shades(int rgb, float... opacities) {
        var shades = new Color[opacities.length];
        for (int i = 0; i < opacities.length; i++) {
            shades[i] = new Color(rgb | Math.round(opacities[i] * 255) << 24, true);
        }
        return shades;
    }

    private static void drawMark(Graphics2D g, Font typeface) {
        final var saved = g.getTransform();
        g.translate(MARK_X, MARK_Y);
        g.scale(MARK_SIZE / HEART_SIDE, MARK_SIZE / HEART_SIDE);
        g.translate(-HEART_INSET, -HEART_INSET);
        drawPetal(g, CORAL_PETAL);
        drawPetal(g, INDIGO_PETAL);
        g.setTransform(saved);

        var frc = g.getFontRenderContext();
        var name = new TextLayout("Revue", font(typeface, NAME_SIZE, NAME_TRACKING), frc);
        float baseline = browserCenteredBaseline(MARK_Y, MARK_SIZE, name.getAscent(), name.getDescent());
        g.setColor(INK);
        name.draw(g, MARK_X + MARK_SIZE + NAME_GAP, baseline);
    }

    private static void drawPetal(Graphics2D g, Petal petal) {
        final var saved = g.getTransform();
        g.rotate(Math.toRadians(petal.degrees()), petal.pivotX(), 17.9185);
        g.setPaint(
            new LinearGradientPaint(
                petal.gradientStart(),
                petal.gradientEnd(),
                new float[] {0, 1},
                new Color[] {petal.startColor(), petal.endColor()}));
        g.fill(svgShape(petal.path()));
        g.setTransform(saved);
    }

    private static Shape svgShape(String svgPath) {
        var shape = new Path2D.Float();
        try (var tokens = new Scanner(svgPath)) {
            while (tokens.hasNext()) {
                switch (tokens.next()) {
                    case "M" -> shape.moveTo(number(tokens), number(tokens));
                    case "L" -> shape.lineTo(number(tokens), number(tokens));
                    case "C" -> shape.curveTo(
                        number(tokens),
                        number(tokens),
                        number(tokens),
                        number(tokens),
                        number(tokens),
                        number(tokens));
                    case "Z" -> shape.closePath();
                    default -> throw new IllegalArgumentException("Unsupported SVG path command in " + svgPath);
                }
            }
        }
        return shape;
    }

    private static float number(Scanner tokens) {
        return Float.parseFloat(tokens.next());
    }

    private void drawQuestion(Graphics2D g, String question) {
        if (question.isEmpty()) {
            return;
        }
        var frc = g.getFontRenderContext();
        var fit = fit(question, frc);
        float lineHeight = fit.size() * LINE_HEIGHT;
        float bodyHeight = BODY_BOTTOM - BODY_TOP;
        float top = BODY_TOP + (bodyHeight - lineHeight * fit.lines().size()) / 2;
        var metrics = fit.font().getLineMetrics("Hg", frc);
        float ascent = metrics.getAscent();
        float descent = metrics.getDescent();
        g.setColor(INK);
        for (String line : fit.lines()) {
            new TextLayout(line, fit.font(), frc)
                .draw(g, TEXT_X, browserCenteredBaseline(top, lineHeight, ascent, descent));
            top += lineHeight;
        }
    }

    private record Fit(Font font, float size, List<String> lines) {
    }

    private Fit fit(String question, FontRenderContext frc) {
        for (float size = LARGEST_QUESTION; size >= SMALLEST_QUESTION; size -= QUESTION_STEP) {
            var font = font(typeface, size, QUESTION_TRACKING);
            int room = linesThatFit(size);
            var lines = wrap(question, font, frc, room + 1);
            if (lines.size() <= room) {
                return new Fit(font, size, lines);
            }
        }
        var font = font(typeface, SMALLEST_QUESTION, QUESTION_TRACKING);
        int room = linesThatFit(SMALLEST_QUESTION);
        var lines = wrap(question, font, frc, room);
        lines.set(room - 1, withEllipsis(lines.get(room - 1), font, frc));
        return new Fit(font, SMALLEST_QUESTION, lines);
    }

    private static int linesThatFit(float size) {
        return (int) ((BODY_BOTTOM - BODY_TOP) / (size * LINE_HEIGHT));
    }

    private static List<String> wrap(String text, Font font, FontRenderContext frc, int lineLimit) {
        var styled = new AttributedString(text, Map.of(TextAttribute.FONT, font));
        var measurer = new LineBreakMeasurer(styled.getIterator(), frc);
        var lines = new ArrayList<String>();
        while (measurer.getPosition() < text.length() && lines.size() < lineLimit) {
            int start = measurer.getPosition();
            int end = measurer.nextOffset(TEXT_WIDTH);
            measurer.setPosition(end);
            lines.add(text.substring(start, end).strip());
        }
        return lines;
    }

    private static String withEllipsis(String line, Font font, FontRenderContext frc) {
        String kept = line.stripTrailing();
        while (!kept.isEmpty() && advance(kept + ELLIPSIS, font, frc) > TEXT_WIDTH) {
            kept = kept.substring(0, kept.length() - Character.charCount(kept.codePointBefore(kept.length())))
                .stripTrailing();
        }
        return kept + ELLIPSIS;
    }

    private static float advance(String text, Font font, FontRenderContext frc) {
        return text.isEmpty() ? 0 : new TextLayout(text, font, frc).getAdvance();
    }

    String displayable(String text) {
        var kept = new StringBuilder();
        Normalizer.normalize(text, Normalizer.Form.NFC).codePoints().forEach(codePoint -> {
            if (Character.isWhitespace(codePoint) || Character.isSpaceChar(codePoint)) {
                kept.append(' ');
            } else if (typeface.canDisplay(codePoint)) {
                kept.appendCodePoint(codePoint);
            }
        });
        return kept.toString().replaceAll(" {2,}", " ").strip();
    }

    private static Font font(Font typeface, float size, float tracking) {
        return typeface.deriveFont(
            Map.of(
                TextAttribute.SIZE,
                size,
                TextAttribute.TRACKING,
                tracking,
                TextAttribute.KERNING,
                TextAttribute.KERNING_ON,
                TextAttribute.LIGATURES,
                TextAttribute.LIGATURES_ON));
    }

    private static float browserCenteredBaseline(float top, float height, float ascent, float descent) {
        return top + (height - (ascent + descent)) / 2 + ascent;
    }
}
