package com.revue.content.presentation;

import java.awt.BasicStroke;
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
 * Draws a reviewer's 1200 × 630 link image: a white flashcard on a fanned coral and lavender stack, with the Revue icon
 * and name above a teaser question. The question shrinks from 76 to 44 pixels to fit, then ends with an ellipsis.
 * Characters the typeface can't draw, such as emoji, are left out.
 *
 * <p>Everything but the question comes from a PNG of {@link #drawBackground(Font)}, which the build draws. Loading it
 * makes the first image after a restart about 0.7 seconds faster on the instance's 0.15 CPU than drawing it.
 */
final class ReviewerLinkImageDrawing {
    private static final int WIDTH = PageMetadata.ShareImage.WIDTH;
    private static final int HEIGHT = PageMetadata.ShareImage.HEIGHT;
    static final String TYPEFACE_RESOURCE = "fonts/Inter-ExtraBold.ttf";
    static final String BACKGROUND_RESOURCE = "link-images/background.png";

    private static final Color PAGE_CENTER = Color.WHITE;
    private static final Color PAGE_EDGE = new Color(0xF9F8F4);
    private static final Color QUESTION_INK = new Color(0x212529);
    private static final Color NAME_INK = new Color(0x080A23);
    static final Color INDIGO = new Color(0x3730A3);

    private static final float CARD_X = 260;
    private static final float CARD_Y = 60;
    private static final float CARD_WIDTH = 680;
    private static final float CARD_HEIGHT = 510;
    private static final float CARD_RADIUS = 44;
    private static final float BACK_WIDTH = 600;
    private static final float BACK_HEIGHT = 452;
    private static final float BACK_RADIUS = 40;
    private static final Point2D.Float STACK_CENTER = new Point2D.Float(600, 318);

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
    private static final float MARK_X = 312;
    private static final float MARK_Y = 104;
    private static final float MARK_SIZE = 56;
    private static final float ICON_SIDE = 36;
    private static final float TILE_INSET = 1;
    private static final float MARK_INSET = 3;
    private static final float RING_WIDTH = ICON_SIDE / 40;
    private static final int SQUIRCLE_CORNER_STEPS = 24;
    static final float TILE_CORNER = 0.38f;
    static final double TILE_GRADIENT_DEGREES = 145;
    static final float[] TILE_GRADIENT_FRACTIONS = {0.35f, 0.75f, 1};
    static final Color[] TILE_GRADIENT_COLORS = {Color.WHITE, new Color(0xF2F1FF), new Color(0xE8E7FB)};
    static final float RING_OPACITY = 0.12f;
    private static final float NAME_GAP = 12;
    private static final float NAME_SIZE = 40;
    private static final float NAME_TRACKING = -0.035f;

    private static final float TEXT_X = 316;
    private static final float TEXT_WIDTH = 568;
    private static final float BODY_TOP = 178;
    private static final float BODY_BOTTOM = 522;
    private static final float LARGEST_QUESTION = 76;
    private static final float SMALLEST_QUESTION = 44;
    private static final float QUESTION_STEP = 2;
    private static final float LINE_HEIGHT = 1.12f;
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
            drawBackCard(g, -8, -118, 14, 160, new Color(0xFFE1DE), new Color(0xFFD0CB));
            drawBackCard(g, 7, 118, 4, 200, new Color(0xE4E2F7), new Color(0xD6D3F1));
            drawShadow(g, 10, 20, 0.06f);
            drawShadow(g, 30, 60, 0.14f);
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
        var ellipse = new AffineTransform();
        ellipse.translate(WIDTH / 2.0, HEIGHT * 0.45);
        ellipse.scale(1, (HEIGHT * 0.9) / (WIDTH * 0.7));
        g.setPaint(
            new RadialGradientPaint(
                new Point2D.Float(0, 0),
                WIDTH * 0.7f,
                new Point2D.Float(0, 0),
                new float[] {0, 0.7f, 1},
                new Color[] {PAGE_CENTER, PAGE_EDGE, PAGE_EDGE},
                MultipleGradientPaint.CycleMethod.NO_CYCLE,
                MultipleGradientPaint.ColorSpaceType.SRGB,
                ellipse));
        g.fillRect(0, 0, WIDTH, HEIGHT);
    }

    private static void drawBackCard(
        Graphics2D g,
        double degrees,
        double shiftX,
        double shiftY,
        double gradientDegrees,
        Color from,
        Color to) {
        final var saved = g.getTransform();
        g.translate(STACK_CENTER.x, STACK_CENTER.y);
        g.rotate(Math.toRadians(degrees));
        g.translate(shiftX, shiftY);
        g.setPaint(
            cssLinearGradient(
                gradientDegrees,
                new Point2D.Float(),
                BACK_WIDTH,
                BACK_HEIGHT,
                new float[] {0, 1},
                new Color[] {from, to}));
        g.fill(rounded(-BACK_WIDTH / 2, -BACK_HEIGHT / 2, BACK_WIDTH, BACK_HEIGHT, BACK_RADIUS));
        g.setTransform(saved);
    }

    private static LinearGradientPaint cssLinearGradient(
        double degrees,
        Point2D center,
        float width,
        float height,
        float[] fractions,
        Color[] colors) {
        double radians = Math.toRadians(degrees);
        double dx = Math.sin(radians);
        double dy = -Math.cos(radians);
        double half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
        return new LinearGradientPaint(
            new Point2D.Double(center.getX() - dx * half, center.getY() - dy * half),
            new Point2D.Double(center.getX() + dx * half, center.getY() + dy * half),
            fractions,
            colors);
    }

    private static void drawShadow(Graphics2D g, float offsetY, float blur, float opacity) {
        float sigma = blur / 2 / SHADOW_SCALE;
        int margin = blurRadius(sigma);
        var shadow = new BufferedImage(
            WIDTH / SHADOW_SCALE + margin * 2,
            HEIGHT / SHADOW_SCALE + margin * 2,
            BufferedImage.TYPE_INT_ARGB_PRE);
        var s = shadow.createGraphics();
        try {
            smooth(s);
            s.setColor(new Color(INDIGO.getRed(), INDIGO.getGreen(), INDIGO.getBlue(), Math.round(opacity * 255)));
            s.fill(
                rounded(
                    margin + CARD_X / SHADOW_SCALE,
                    margin + (CARD_Y + offsetY) / SHADOW_SCALE,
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
        g.scale(MARK_SIZE / 36, MARK_SIZE / 36);
        drawIcon(g);
        g.setTransform(saved);

        var frc = g.getFontRenderContext();
        var name = new TextLayout("Revue", font(typeface, NAME_SIZE, NAME_TRACKING), frc);
        float baseline = browserCenteredBaseline(MARK_Y, MARK_SIZE, name.getAscent(), name.getDescent());
        g.setColor(NAME_INK);
        name.draw(g, MARK_X + MARK_SIZE + NAME_GAP, baseline);
    }

    private static void drawIcon(Graphics2D g) {
        float tileSide = ICON_SIDE - 2 * TILE_INSET;
        g.setPaint(
            cssLinearGradient(
                TILE_GRADIENT_DEGREES,
                new Point2D.Float(ICON_SIDE / 2, ICON_SIDE / 2),
                tileSide,
                tileSide,
                TILE_GRADIENT_FRACTIONS,
                TILE_GRADIENT_COLORS));
        g.fill(squircle(TILE_INSET, tileSide));
        float ringInset = TILE_INSET + RING_WIDTH / 2;
        g.setColor(new Color(INDIGO.getRed(), INDIGO.getGreen(), INDIGO.getBlue(), Math.round(RING_OPACITY * 255)));
        g.setStroke(new BasicStroke(RING_WIDTH));
        g.draw(squircle(ringInset, ICON_SIDE - 2 * ringInset));

        final var saved = g.getTransform();
        g.translate(MARK_INSET, MARK_INSET);
        g.scale((ICON_SIDE - 2 * MARK_INSET) / ICON_SIDE, (ICON_SIDE - 2 * MARK_INSET) / ICON_SIDE);
        drawPetal(g, CORAL_PETAL);
        drawPetal(g, INDIGO_PETAL);
        g.setTransform(saved);
    }

    private static Shape squircle(float origin, float side) {
        double radius = side * TILE_CORNER;
        double near = origin + radius;
        double far = origin + side - radius;
        double[][] corners = {{far, far, 1, 1}, {near, far, -1, 1}, {near, near, -1, -1}, {far, near, 1, -1}};
        var outline = new Path2D.Double();
        for (int corner = 0; corner < corners.length; corner++) {
            for (int step = 0; step <= SQUIRCLE_CORNER_STEPS; step++) {
                int turned = corner % 2 == 0 ? step : SQUIRCLE_CORNER_STEPS - step;
                double angle = (double) turned / SQUIRCLE_CORNER_STEPS * Math.PI / 2;
                double x = corners[corner][0] + corners[corner][2] * radius * Math.sqrt(Math.cos(angle));
                double y = corners[corner][1] + corners[corner][3] * radius * Math.sqrt(Math.sin(angle));
                if (corner == 0 && step == 0) {
                    outline.moveTo(x, y);
                } else {
                    outline.lineTo(x, y);
                }
            }
        }
        outline.closePath();
        return outline;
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
        g.setColor(QUESTION_INK);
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
