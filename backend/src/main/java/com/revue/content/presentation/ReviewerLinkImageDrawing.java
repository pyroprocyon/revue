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
import java.awt.geom.Path2D;
import java.awt.geom.Point2D;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.awt.image.ConvolveOp;
import java.awt.image.Kernel;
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
 * Draws a reviewer's 1200 × 630 link image: a white card on the logo's blue and violet, with the Revue logo and name
 * above a teaser question. The question shrinks from 96 to 52 pixels to fit, then ends with an ellipsis. Characters the
 * typeface can't draw, such as emoji, are left out.
 *
 * <p>Everything but the question comes from a PNG of {@link #drawBackground(Font)}, which the build draws. Loading it
 * makes the first image after a restart about 0.7 seconds faster on the instance's 0.15 CPU than drawing it.
 */
final class ReviewerLinkImageDrawing {
    private static final int WIDTH = PageMetadata.ShareImage.WIDTH;
    private static final int HEIGHT = PageMetadata.ShareImage.HEIGHT;
    static final String TYPEFACE_RESOURCE = "fonts/Inter-ExtraBold.ttf";
    static final String BACKGROUND_RESOURCE = "link-images/background.png";

    private static final double PAGE_GRADIENT_DEGREES = 100;
    private static final Color GLOW = new Color(255, 255, 255, 51);
    private static final Color GLOW_END = new Color(255, 255, 255, 0);
    private static final Color SHADOW = new Color(10, 8, 60, 87);
    private static final Color INK = new Color(0x080A23);

    private static final float CARD_X = 68;
    private static final float CARD_Y = 52;
    private static final float CARD_WIDTH = 1064;
    private static final float CARD_HEIGHT = 526;
    private static final float CARD_RADIUS = 52;
    private static final float SHADOW_DROP = 24;
    private static final float SHADOW_BLUR = 60;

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
        new Color(0xFF6A5C),
        new Color(0xF63A6A));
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
        new Color(0x333AD8),
        new Color(0x661CF0));
    private static final float MARK_X = 128;
    private static final float MARK_Y = 98;
    private static final float MARK_SIZE = 64;
    private static final float HEART_INSET = 4;
    private static final float HEART_SIDE = 28;
    private static final float NAME_GAP = 14;
    private static final float NAME_SIZE = 50;
    private static final float NAME_TRACKING = -0.035f;

    private static final float TEXT_X = 128;
    private static final float TEXT_WIDTH = 944;
    private static final float BODY_TOP = 176;
    private static final float BODY_BOTTOM = 536;
    private static final float LARGEST_QUESTION = 96;
    private static final float SMALLEST_QUESTION = 52;
    private static final float QUESTION_STEP = 2;
    private static final float LINE_HEIGHT = 1.1f;
    private static final float QUESTION_TRACKING = -0.022f;
    private static final String ELLIPSIS = "…";
    private static final float JPEG_QUALITY = 0.86f;
    private static final int SHADOW_SCALE = 4;

    /** One half of the heart, as the favicon draws it: an upright shape and its gradient line, turned around a pivot. */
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
            drawPage(g);
            drawShadow(g);
            g.setColor(Color.WHITE);
            g.fill(rounded(CARD_X, CARD_Y, CARD_WIDTH, CARD_HEIGHT, CARD_RADIUS));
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

    private static void drawPage(Graphics2D g) {
        double angle = Math.toRadians(PAGE_GRADIENT_DEGREES);
        double across = Math.sin(angle);
        double down = -Math.cos(angle);
        double reach = (WIDTH * across + HEIGHT * down) / 2;
        g.setPaint(
            new LinearGradientPaint(
                new Point2D.Double(WIDTH / 2.0 - across * reach, HEIGHT / 2.0 - down * reach),
                new Point2D.Double(WIDTH / 2.0 + across * reach, HEIGHT / 2.0 + down * reach),
                new float[] {0, 0.85f},
                new Color[] {INDIGO_PETAL.startColor(), INDIGO_PETAL.endColor()}));
        g.fillRect(0, 0, WIDTH, HEIGHT);

        float glowRadius = WIDTH * 0.55f;
        var ellipse = new AffineTransform();
        ellipse.translate(WIDTH * 0.08, 0);
        ellipse.scale(1, HEIGHT * 0.8 / glowRadius);
        g.setPaint(
            new RadialGradientPaint(
                new Point2D.Float(),
                glowRadius,
                new Point2D.Float(),
                new float[] {0, 0.7f},
                new Color[] {GLOW, GLOW_END},
                MultipleGradientPaint.CycleMethod.NO_CYCLE,
                MultipleGradientPaint.ColorSpaceType.SRGB,
                ellipse));
        g.fillRect(0, 0, WIDTH, HEIGHT);
    }

    private static void drawShadow(Graphics2D g) {
        float sigma = SHADOW_BLUR / 2 / SHADOW_SCALE;
        int margin = blurRadius(sigma);
        var shadow = new BufferedImage(
            WIDTH / SHADOW_SCALE + margin * 2,
            HEIGHT / SHADOW_SCALE + margin * 2,
            BufferedImage.TYPE_INT_ARGB_PRE);
        var s = shadow.createGraphics();
        try {
            smooth(s);
            s.setColor(SHADOW);
            s.fill(
                rounded(
                    margin + CARD_X / SHADOW_SCALE,
                    margin + (CARD_Y + SHADOW_DROP) / SHADOW_SCALE,
                    CARD_WIDTH / SHADOW_SCALE,
                    CARD_HEIGHT / SHADOW_SCALE,
                    CARD_RADIUS / SHADOW_SCALE));
        } finally {
            s.dispose();
        }
        var blurred = gaussian(gaussian(shadow, sigma, true), sigma, false);
        int offset = -margin * SHADOW_SCALE;
        g.drawImage(
            blurred,
            offset,
            offset,
            blurred.getWidth() * SHADOW_SCALE,
            blurred.getHeight() * SHADOW_SCALE,
            null);
    }

    private static int blurRadius(float sigma) {
        return (int) Math.ceil(sigma * 3);
    }

    private static BufferedImage gaussian(BufferedImage source, float sigma, boolean horizontal) {
        int radius = blurRadius(sigma);
        int size = radius * 2 + 1;
        float[] weights = new float[size];
        float total = 0;
        for (int i = 0; i < size; i++) {
            int distance = i - radius;
            weights[i] = (float) Math.exp(-(distance * distance) / (2 * sigma * sigma));
            total += weights[i];
        }
        for (int i = 0; i < size; i++) {
            weights[i] /= total;
        }
        var kernel = horizontal ? new Kernel(size, 1, weights) : new Kernel(1, size, weights);
        return new ConvolveOp(kernel, ConvolveOp.EDGE_ZERO_FILL, null).filter(source, null);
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

    private static RoundRectangle2D rounded(float x, float y, float width, float height, float radius) {
        return new RoundRectangle2D.Float(x, y, width, height, radius * 2, radius * 2);
    }
}
